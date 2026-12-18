// The rows "Drehen", "Verschieben" and "Ringmenü" of the settings page "Navigation": which mouse button does it, alone or with one held key
// (keys/mouse-binding.ts). Each row shows the combination on key caps. "Ändern" records the next one in the same place: hold a key and press a mouse
// button there, Esc or a press elsewhere ends it (the same recorder as the page "Tastatur", keys/key-recording.ts). The two select fields below choose the held key and
// the button without a mouse. Nothing is taken over silently: what already has a combination is named in a question with a way out (swap, take over,
// cancel); one that cannot be given is refused in the line under the row, whose room is always kept. Every change applies and is stored at once.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../i18n/runtime.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { chordLabel } from "../../keys/chord-label.ts";
import { readChord } from "../../keys/chord.ts";
import { keyCommands } from "../../keys/key-commands.ts";
import { recordKeys } from "../../keys/key-recording.ts";
import { keyOf } from "../../keys/keymap.ts";
import { keymapStore } from "../../keys/keymap-runtime.ts";
import { bindingLabel, bindingParts, buttonLabel, holdLabel } from "../../keys/mouse-binding-label.ts";
import {
  checkMouseBinding,
  DEFAULT_MOUSE_BINDINGS,
  HOLD_KEYS,
  HOLD_MODIFIERS,
  holdRefusal,
  isHeld,
  MOUSE_BUTTONS,
  mouseButtonOf,
  sameBinding,
  stepKeyOf,
  withMouseBinding,
  type MouseAction,
  type MouseBinding,
  type MouseBindings,
  type MouseOverlap,
} from "../../keys/mouse-binding.ts";
import { heldNow, swallowNextMenu } from "../../keys/mouse-input.ts";
import { saveMouseBindings, useMouseBindings } from "../../keys/mouse-runtime.ts";
import { Button, IconButton } from "../../ui/Button.tsx";
import { useConfirm } from "../../ui/Confirm.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { ChordCaps } from "../../ui/KeyCap.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { ChoiceSelect } from "./ChoiceSelect.tsx";
import { Row } from "./SettingsRow.tsx";

const ACTION_LABEL: Record<MouseAction, MessageKey> = { orbit: "main.mouse.orbit", pan: "main.mouse.pan", ring: "main.mouse.ring" };

/** How long the right button of a recorded press may stay down before its menu event is no longer swallowed. */
const RECORDED_PRESS_MS = 3000;

/** The held keys a press was made with. */
function heldOfPress(): string[] {
  const held = heldNow();
  return [...HOLD_MODIFIERS.filter((m) => isHeld(m, held)), ...held.keys];
}

/** A text that starts a sentence or a title. */
const sentence = (text: string, language: string): string => text.charAt(0).toLocaleUpperCase(language) + text.slice(1);

export function MouseRows() {
  const { t, language } = useI18n();
  const bindings = useMouseBindings();
  return (
    <>
      <MouseRow action="orbit" testId="setting-mouse-orbit" bindings={bindings}>
        {t("main.mouse.orbitHelp", { step: holdLabel(stepKeyOf(bindings), language) })} {t("main.mouse.altLeft")}
      </MouseRow>
      <MouseRow action="pan" testId="setting-mouse-pan" bindings={bindings}>
        {t("main.mouse.panHelp")}
      </MouseRow>
      <MouseRow action="ring" testId="setting-mouse-ring" bindings={bindings}>
        {t("main.mouse.ringHelp")}
      </MouseRow>
    </>
  );
}

/** What the mouse does now, in one sentence. */
export function MouseHelp() {
  const { t, language } = useI18n();
  const b = useMouseBindings();
  return <>{sentence(t("main.mouse.mouseHelp", { orbit: bindingLabel(t, language, b.orbit), pan: bindingLabel(t, language, b.pan) }), language)}</>;
}

function MouseRow({ action, testId, bindings, children }: { action: MouseAction; testId: string; bindings: MouseBindings; children: ReactNode }) {
  const { t, language } = useI18n();
  const confirm = useConfirm();
  const [recording, setRecording] = useState(false);
  const [refused, setRefused] = useState("");
  const zone = useRef<HTMLDivElement>(null);
  const changeButton = useRef<HTMLButtonElement>(null);
  const binding = bindings[action];
  const name = t(ACTION_LABEL[action]);
  const label = (b: MouseBinding): string => bindingLabel(t, language, b);
  const focusChange = () => requestAnimationFrame(() => changeButton.current?.focus());

  const commandsOf = (key: string): string[] => {
    const commands = keyCommands();
    const state = keymapStore.getState();
    return commands.filter((c) => keyOf(state, commands, c.id) === key).map((c) => t("main.mouse.quoted", { name: c.label(t) }));
  };
  const overlapText = (o: MouseOverlap): string => {
    switch (o.kind) {
      case "select": return t(o.hold === "Ctrl" ? "main.mouse.overlap.selectCtrl" : "main.mouse.overlap.selectShift");
      case "seeThrough": return t("main.mouse.overlap.seeThrough");
      case "history": return t(o.button === "Back" ? "main.mouse.overlap.historyBack" : "main.mouse.overlap.historyForward");
      case "altOrbit": return t("main.mouse.overlap.altOrbit");
      case "command": return t("main.mouse.overlap.command", { key: chordLabel(o.key, language), commands: o.commands.join(", ") });
    }
  };
  const refusal = (key: string): string | null => {
    const reason = holdRefusal(key);
    if (reason === null) return null;
    return t("main.mouse.refused.key", { key: chordLabel(key, language), reason: reason === "arrows" ? t("main.mouse.refused.arrows") : t(`main.keys.reserved.${reason}` as MessageKey) });
  };

  /** Gives the action this combination, after the question it needs. Returns false when it was refused (a recording then goes on). */
  const wish = (wanted: MouseBinding): boolean => {
    const attempt = checkMouseBinding(bindings, action, wanted, commandsOf);
    if (attempt.kind === "left" || attempt.kind === "ringLeft") {
      setRefused(t(`main.mouse.refused.${attempt.kind}`));
      return false;
    }
    if (attempt.kind === "reserved") {
      setRefused(refusal(wanted.hold!) ?? "");
      return false;
    }
    setRefused("");
    if (attempt.kind === "same") return true;
    const next = withMouseBinding(bindings, action, wanted);
    if (attempt.kind === "free") {
      saveMouseBindings(next);
      return true;
    }
    const combination = label(wanted);
    const step = stepKeyOf(next) !== stepKeyOf(bindings) ? ` ${t("main.mouse.stepNote", { step: holdLabel(stepKeyOf(next), language) })}` : "";
    void confirm(
      attempt.kind === "taken"
        ? {
            title: sentence(t("main.mouse.swapTitle", { combination }), language),
            message: t("main.mouse.swapText", { action: name, combination, other: t(ACTION_LABEL[attempt.by]), old: label(next[attempt.by]) }) + step,
            confirmLabel: t("main.mouse.swapButton"),
          }
        : { title: sentence(t("main.mouse.overlapTitle", { combination }), language), message: overlapText(attempt.with) + step, confirmLabel: t("main.mouse.overlapButton") },
    ).then((yes) => {
      if (yes) saveMouseBindings(next);
      focusChange();
    });
    return true;
  };
  const wishRef = useRef(wish);
  useEffect(() => {
    wishRef.current = wish;
  });

  // While the row records, keys and mouse buttons belong to it and to nothing else.
  useEffect(() => {
    if (!recording) return;
    const end = () => {
      setRecording(false);
      focusChange();
    };
    const stop = recordKeys((event) => {
      const read = readChord({ key: event.key, code: event.code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false });
      if (read.kind === "modifier") return;
      if (read.kind === "unsupported") return setRefused(t("main.mouse.refused.unsupported"));
      if (read.parts.key === "Escape") {
        setRefused("");
        return end();
      }
      setRefused(refusal(read.parts.key) ?? "");
    });
    const onDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !zone.current?.contains(event.target)) {
        setRefused("");
        setRecording(false);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.button === 2) swallowNextMenu(RECORDED_PRESS_MS);
      const button = mouseButtonOf(event.button);
      const held = heldOfPress();
      if (button === null) return setRefused(t("main.mouse.refused.invalidButton"));
      if (held.length > 1) return setRefused(t("main.mouse.refused.many"));
      if (wishRef.current({ hold: held[0] ?? null, button })) end();
    };
    window.addEventListener("pointerdown", onDown, true);
    zone.current?.focus();
    return () => {
      stop();
      window.removeEventListener("pointerdown", onDown, true);
    };
    // The words of a message are the only thing the language changes here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, t, language]);

  const preset = DEFAULT_MOUSE_BINDINGS[action];
  const changed = !sameBinding(binding, preset);
  return (
    <Row label={name} testId={testId}>
      <div data-testid={`mouse-${action}`} data-binding={bindingParts(t, language, binding).join(" + ")} data-recording={recording || undefined}>
        <div className="flex min-h-9 items-center gap-2">
          {recording ? (
            <div
              ref={zone}
              tabIndex={-1}
              role="group"
              aria-label={t("main.mouse.recordingLabel", { action: name })}
              data-testid="mouse-zone"
              className="relative flex min-h-9 w-[376px] max-w-full cursor-crosshair flex-wrap items-center justify-between gap-x-3 gap-y-0.5 overflow-hidden rounded-ctl border border-primary bg-primary-soft px-2.5 py-1 select-none"
            >
              <span className="text-[13px] font-semibold">{t("main.mouse.recording")}</span>
              <small className="text-[11.5px] text-muted">{t("main.mouse.recordingHint")}</small>
              <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" />
            </div>
          ) : (
            <div className="flex min-h-9 w-[376px] max-w-full items-center justify-between gap-2">
              <span className="flex min-h-9 min-w-0 flex-1 items-center rounded-ctl border border-line px-2.5 py-1" data-testid="mouse-combination">
                <ChordCaps parts={bindingParts(t, language, binding)} />
              </span>
              <Button
                ref={changeButton}
                onClick={() => {
                  setRefused("");
                  setRecording(true);
                }}
                aria-label={t("main.mouse.changeName", { action: name, value: label(binding) })}
                data-testid="mouse-change"
              >
                {t("main.mouse.change")}
              </Button>
            </div>
          )}
          <Tip label={changed ? t("main.mouse.resetName", { action: name, value: label(preset) }) : t("main.mouse.resetNone", { action: name })} fixed align="end">
            <IconButton label={t("main.mouse.resetName", { action: name, value: label(preset) })} disabled={!changed} onClick={() => wish(preset)} data-testid="mouse-reset" className="-my-0.5 text-[16px]">
              <Glyph name="undo" />
            </IconButton>
          </Tip>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px]">
          <ChoiceSelect
            caption={t("main.mouse.holdLabel")}
            label={t("main.mouse.holdMenu", { action: name, value: binding.hold === null ? t("main.mouse.noHold") : holdLabel(binding.hold, language) })}
            value={binding.hold ?? ""}
            options={["", ...HOLD_KEYS].map((hold) => ({ value: hold, label: hold === "" ? t("main.mouse.noHold") : holdLabel(hold, language) }))}
            onChange={(hold) => void wish({ ...binding, hold: hold === "" ? null : hold })}
            testId="mouse-hold"
          />
          <ChoiceSelect
            caption={t("main.mouse.buttonLabel")}
            label={t("main.mouse.buttonMenu", { action: name, value: buttonLabel(t, binding.button) })}
            value={binding.button}
            options={MOUSE_BUTTONS.map((button) => ({ value: button, label: t(`main.mouse.buttonsShort.${button}`) }))}
            onChange={(button) => void wish({ ...binding, button })}
            testId="mouse-button"
          />
        </div>
        {/* Help and refusal share one place of fixed height, so a message moves nothing. */}
        <div className="mt-1.5 grid min-h-9 text-[12.5px] leading-[1.4]">
          <p className={cx("col-start-1 row-start-1 text-muted", refused && "invisible")}>{children}</p>
          <p role="status" data-testid="mouse-refused" className="col-start-1 row-start-1 flex items-start gap-1.5 text-fg">
            {refused ? (
              <>
                <span className="flex h-[1.4em] items-center text-warning [&_svg]:size-[15px]">
                  <Glyph name="warning" />
                </span>
                <span className="min-w-0 select-text">{refused}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>
    </Row>
  );
}
