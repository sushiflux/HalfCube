// The settings page "Tastatur": the preset (HalfCube or "Fusion-ähnlich", with the
// trademark notice under the choice), a search by word start and key, the filter Alle / Geändert / Ohne Taste, and every command in its group with its
// scope and its key. A click on the key starts the recording right there: the next key press is taken (keys/key-recording.ts: no command starts, no
// other key handler sees it), Esc cancels, a fixed key is refused with its reason while the recording goes on, a modifier alone is ignored. A key another
// command has in an overlapping scope opens a conflict row below the command ("Taste wegnehmen", "Tauschen", "Abbrechen"); nothing is overwritten
// silently, and resetting a row goes through the same question. Every change applies at once and is stored (there is no save button); the user's own
// changes stay when the preset changes. The fixed keys follow at the end with a lock and their reason.
import { useEffect, useRef, useState, type RefObject } from "react";
import { useI18n } from "../../i18n/runtime.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { chordLabel, chordParts } from "../../keys/chord-label.ts";
import { readChord } from "../../keys/chord.ts";
import { keyCommands, type FixedKey, type KeyCommand } from "../../keys/key-commands.ts";
import { recordKeys } from "../../keys/key-recording.ts";
import {
  canSwap,
  changedCount,
  checkKey,
  droppedPresetKeys,
  isChanged,
  keyOf,
  presetKeyOf,
  resetAllKeys,
  resetKey,
  resolveConflict,
  setKey,
  switchPreset,
  type KeymapState,
  type PendingKey,
} from "../../keys/keymap.ts";
import { keymapStore, useKeymap } from "../../keys/keymap-runtime.ts";
import { KEY_PRESETS, type KeyPresetId } from "../../keys/keymap-schema.ts";
import { Button, IconButton } from "../../ui/Button.tsx";
import { useConfirm } from "../../ui/Confirm.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { ChordCaps } from "../../ui/KeyCap.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { SearchField } from "../../ui/SearchField.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { fixedKeyCaps, fixedKeyText, fixedRowTestId, KEY_FILTERS, keyRowTestId, SCOPE_LABEL, SCOPE_TIP, visibleFixed, visibleGroups, type KeyFilter } from "./keys-settings-model.ts";

const PRESET_LABEL: Record<KeyPresetId, MessageKey> = { standard: "main.keys.presetStandard", fusion: "main.keys.presetFusion" };
const FILTER_LABEL: Record<KeyFilter, MessageKey> = { all: "main.keys.filterAll", changed: "main.keys.filterChanged", none: "main.keys.filterNone" };

/** The grid of a row: icon, name, scope, key, reset. One for the command rows and the fixed rows, so their columns line up. */
const ROW_GRID = "grid grid-cols-[24px_minmax(0,1fr)_76px_250px_40px] items-center gap-x-2.5";

export function KeysSettings() {
  const { t, language } = useI18n();
  const state = useKeymap();
  const confirm = useConfirm();
  const commands = keyCommands();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<KeyFilter>("all");
  /** The command whose row waits for a key. */
  const [recording, setRecording] = useState<string | null>(null);
  /** A conflict shown below its row until it is answered. */
  const [pending, setPending] = useState<PendingKey | null>(null);
  /** The line above the list: why a key was refused (the recording goes on). */
  const [refused, setRefused] = useState("");
  const keyButtons = useRef(new Map<string, HTMLButtonElement>());
  const cancelButton = useRef<HTMLButtonElement>(null);

  const nameOf = (id: string): string => commands.find((c) => c.id === id)?.label(t) ?? id;
  const scopeName = (id: string): string => {
    const scope = commands.find((c) => c.id === id)?.scope;
    return scope ? t(SCOPE_LABEL[scope]) : "";
  };
  const label = (chord: string): string => chordLabel(chord, language);
  const apply = (next: KeymapState) => keymapStore.set(next);
  const focusKey = (id: string) => requestAnimationFrame(() => keyButtons.current.get(id)?.focus());

  // While a row records, every key press comes here first (and only here).
  useEffect(() => {
    if (recording === null) return;
    const id = recording;
    const stop = recordKeys((event) => {
      const read = readChord(event);
      if (read.kind === "modifier") return;
      if (read.kind === "chord" && read.chord === "Escape") {
        setRecording(null);
        setRefused("");
        focusKey(id);
        return;
      }
      if (read.kind === "unsupported") {
        setRefused(t("main.keys.unsupported"));
        return;
      }
      const now = keymapStore.getState();
      const attempt = checkKey(now, commands, id, read.chord);
      if (attempt.kind === "reserved") {
        setRefused(t("main.keys.rejected", { key: label(read.chord), reason: t(`main.keys.reserved.${attempt.reason}` as MessageKey) }));
        return;
      }
      setRecording(null);
      setRefused("");
      if (attempt.kind === "conflict") {
        setPending({ id, chord: read.chord, with: attempt.with });
        return;
      }
      if (attempt.kind === "free") apply(setKey(now, id, read.chord));
      focusKey(id);
    });
    // A click anywhere but on the recording key ends the recording, as Esc does.
    const onPointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !keyButtons.current.get(id)?.contains(event.target)) {
        setRecording(null);
        setRefused("");
      }
    };
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      stop();
      window.removeEventListener("pointerdown", onPointer, true);
    };
    // The handler reads the store's state itself; t and language only change the words of the message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, t, language]);

  // A conflict that appears takes the focus to its "Abbrechen" (the safe choice, as in every question with a destructive answer).
  useEffect(() => {
    if (pending) requestAnimationFrame(() => cancelButton.current?.focus());
  }, [pending]);

  const startRecording = (id: string) => {
    setPending(null);
    setRefused("");
    setRecording((current) => (current === id ? null : id));
  };

  const answer = (how: "take" | "swap" | "cancel") => {
    if (!pending) return;
    const id = pending.id;
    if (how !== "cancel") {
      const next = resolveConflict(keymapStore.getState(), commands, pending, how);
      if (next) apply(next);
    }
    setPending(null);
    focusKey(id);
  };

  const resetRow = (id: string) => {
    setRecording(null);
    setRefused("");
    const result = resetKey(keymapStore.getState(), commands, id);
    if ("pending" in result) setPending(result.pending);
    else {
      setPending(null);
      apply(result.state);
    }
  };

  const changed = changedCount(state, commands);
  const resetAll = async () => {
    if (changed === 0) return;
    setRecording(null);
    setPending(null);
    const preset = t(PRESET_LABEL[state.preset]);
    const yes = await confirm({
      title: t("main.keys.confirmTitle"),
      message: changed === 1 ? t("main.keys.confirmOne", { preset }) : t("main.keys.confirmMany", { count: changed, preset }),
      confirmLabel: t("main.keys.confirmButton"),
      tone: "destructive",
    });
    if (yes) apply(resetAllKeys(keymapStore.getState()));
  };

  const groups = visibleGroups(commands, state, t, language, query, filter);
  const fixed = visibleFixed(t, language, query, filter);
  const dropped = droppedPresetKeys(state, commands);
  const droppedText = dropped.length > 0 ? t("main.keys.dropped", { list: dropped.map((id) => `${nameOf(id)} (${label(presetKeyOf(state.preset, id))})`).join(", ") }) : "";
  const message = refused || droppedText;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="keys-settings" data-preset={state.preset} data-recording={recording ?? undefined}>
      {/* The bar: preset, search, filter, reset all. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1" data-testid="setting-keys-preset">
        <Segmented<KeyPresetId>
          label={t("main.keys.preset")}
          value={state.preset}
          onChange={(preset) => {
            setPending(null);
            setRecording(null);
            apply(switchPreset(keymapStore.getState(), preset));
          }}
          options={KEY_PRESETS.map((p) => ({ value: p, label: t(PRESET_LABEL[p]), testId: `keys-preset-${p}` }))}
        />
        <SearchField value={query} onChange={setQuery} label={t("main.keys.search")} clearLabel={t("main.keys.clearSearch")} className="w-[250px]" testId="keys-search" />
        <Segmented<KeyFilter>
          size="sm"
          label={t("main.keys.filter")}
          value={filter}
          onChange={setFilter}
          options={KEY_FILTERS.map((f) => ({ value: f, label: t(FILTER_LABEL[f]), testId: `keys-filter-${f}` }))}
        />
        <Tip label={changed === 0 ? t("main.keys.resetAllNone") : changed === 1 ? t("main.keys.resetAllOne") : t("main.keys.resetAllMany", { count: changed })} fixed align="end" className="ml-auto">
          <Button size="sm" icon={<Glyph name="undo" />} disabled={changed === 0} onClick={() => void resetAll()} data-testid="keys-reset-all">
            {t("main.keys.resetAll")}
          </Button>
        </Tip>
      </div>
      {/* The words of the preset: both texts share one cell, so the line keeps its height when the preset changes; the trademark notice always stands under the choice. */}
      <div className="mt-2 grid text-[12.5px] leading-[1.4] text-muted" data-testid="keys-preset-help">
        {KEY_PRESETS.map((p) => (
          <span key={p} className={cx("col-start-1 row-start-1", state.preset !== p && "invisible")} aria-hidden={state.preset !== p ? true : undefined}>
            {t(p === "standard" ? "main.keys.helpStandard" : "main.keys.helpFusion")}
          </span>
        ))}
      </div>
      <p className="text-[12px] leading-[1.4] text-muted" data-testid="keys-brand-notice">
        {t("main.keys.brandNotice")}
      </p>
      {/* Why a key was refused, or which preset keys stay free; its room is kept, so the list does not move when it comes or goes. */}
      <div
        role="status"
        aria-live="polite"
        data-testid="keys-message"
        data-kind={refused ? "refused" : droppedText ? "dropped" : undefined}
        className={cx("flex min-h-[38px] items-start gap-1.5 pt-1.5 text-[12.5px] leading-[1.35]", refused ? "text-fg" : "text-muted")}
      >
        {message ? (
          <>
            {refused ? (
              <span className="mt-px text-[15px] text-warning">
                <Glyph name="warning" />
              </span>
            ) : null}
            <span className="min-w-0 flex-1 select-text">{message}</span>
          </>
        ) : null}
      </div>

      <ScrollArea className="min-h-0 flex-1 border-t border-line" viewportClassName="h-full overflow-x-hidden pr-2 pb-4" edgeCues>
        <div role="list" aria-label={t("main.keys.list")} data-testid="setting-keys">
          {groups.length === 0 && fixed.length === 0 ? (
            <p className="px-1 pt-4 text-[13px] text-muted" data-testid="keys-empty">
              {t("main.keys.empty")}
            </p>
          ) : null}
          {groups.map((group) => (
            <div key={group.id} role="group" aria-label={group.label} data-testid={`keys-group-${group.id}`}>
              <div className="px-1 pt-3 pb-1 text-[12px] font-semibold text-muted">{group.label}</div>
              {group.commands.map((command) => (
                <CommandRow
                  key={command.id}
                  command={command}
                  state={state}
                  commands={commands}
                  recording={recording === command.id}
                  pending={pending?.id === command.id ? pending : null}
                  onRecord={() => startRecording(command.id)}
                  onReset={() => resetRow(command.id)}
                  onAnswer={answer}
                  keyRef={(el) => {
                    if (el) keyButtons.current.set(command.id, el);
                    else keyButtons.current.delete(command.id);
                  }}
                  cancelRef={cancelButton}
                  nameOf={nameOf}
                  scopeName={scopeName}
                  label={label}
                />
              ))}
            </div>
          ))}
          {fixed.length > 0 ? (
            <div role="group" aria-label={t("main.keys.groupFixed")} data-testid="keys-group-fixed">
              <div className="px-1 pt-3 pb-1 text-[12px] font-semibold text-muted">{t("main.keys.groupFixed")}</div>
              {fixed.map((key) => (
                <FixedRow key={key.id} fixed={key} />
              ))}
              <p className="px-1 pt-2 text-[12px] leading-[1.4] text-muted" data-testid="keys-provisional">
                {t("main.keys.provisional")}
              </p>
            </div>
          ) : null}
        </div>
      </ScrollArea>
    </div>
  );
}

interface CommandRowProps {
  command: KeyCommand;
  state: KeymapState;
  commands: readonly KeyCommand[];
  recording: boolean;
  pending: PendingKey | null;
  onRecord: () => void;
  onReset: () => void;
  onAnswer: (how: "take" | "swap" | "cancel") => void;
  keyRef: (el: HTMLButtonElement | null) => void;
  cancelRef: RefObject<HTMLButtonElement | null>;
  nameOf: (id: string) => string;
  scopeName: (id: string) => string;
  label: (chord: string) => string;
}

function CommandRow({ command, state, commands, recording, pending, onRecord, onReset, onAnswer, keyRef, cancelRef, nameOf, scopeName, label }: CommandRowProps) {
  const { t, language } = useI18n();
  const name = command.label(t);
  const chord = keyOf(state, commands, command.id);
  const own = isChanged(state, command.id);
  const preset = presetKeyOf(state.preset, command.id);
  const swap = pending !== null && canSwap(state, commands, pending);
  const shown = pending ? pending.chord : chord;
  return (
    <div role="listitem" data-testid={keyRowTestId(command.id)} data-key={chord} data-changed={own ? "" : undefined} data-recording={recording ? "" : undefined} data-pending={pending ? "" : undefined}>
      <div className={cx(ROW_GRID, "min-h-10 border-b px-1", recording || pending ? "border-transparent bg-primary-soft" : "border-line")}>
        <span aria-hidden="true" className="inline-flex text-[18px] text-muted">
          <Glyph name={command.glyph} />
        </span>
        <span className="flex min-w-0 items-center gap-2 text-[13px]">
          {/* The name of a command wraps when the row is too narrow for it (a longer word of another language), never cut: the row grows by a line. */}
          <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{name}</span>
          {own ? (
            <span className="flex-none rounded-sm border border-primary px-1.5 text-[11px] leading-[15px] font-semibold text-primary" data-testid="keys-changed">
              {t("main.keys.changed")}
            </span>
          ) : null}
        </span>
        <Tip label={t(SCOPE_TIP[command.scope])} fixed>
          <span className={cx("block rounded-sm border px-1.5 text-center text-[11.5px] leading-[17px] font-medium whitespace-nowrap", command.scope === "body" ? "border-line text-muted" : "border-primary text-primary")} data-testid="keys-scope">
            {t(SCOPE_LABEL[command.scope])}
          </span>
        </Tip>
        <span className="flex min-w-0">
          <button
            ref={keyRef}
            type="button"
            onClick={onRecord}
            aria-label={recording ? t("main.keys.recordingLabel", { name }) : chord ? t("main.keys.keyButton", { name, key: label(chord) }) : t("main.keys.keyButtonNone", { name })}
            aria-pressed={recording}
            data-testid="keys-key"
            className={cx(
              "relative inline-flex h-[30px] min-w-[150px] cursor-pointer items-center gap-2 overflow-hidden rounded-ctl border px-2 text-left outline-offset-2",
              recording
                ? "w-[236px] justify-between border-primary bg-surface"
                : pending
                  ? "border-warning bg-surface"
                  : "border-transparent hover:border-line-strong hover:bg-surface-2",
            )}
          >
            {recording ? (
              <>
                <span className="text-[13px] font-semibold">{t("main.keys.recording")}</span>
                <small className="text-[11.5px] text-muted">{t("main.keys.recordingHint")}</small>
                <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" />
              </>
            ) : shown ? (
              <ChordCaps parts={chordParts(shown, language)} />
            ) : (
              <span className="text-[12.5px] text-muted italic">{t("main.keys.noKey")}</span>
            )}
          </button>
        </span>
        <Tip label={own ? t("main.keys.resetTip", { key: preset ? label(preset) : t("main.keys.noKey") }) : t("main.keys.resetNone")} fixed align="end">
          <IconButton label={t("main.keys.reset", { name })} disabled={!own} onClick={onReset} data-testid="keys-reset" className="text-[16px]">
            <Glyph name="undo" />
          </IconButton>
        </Tip>
      </div>
      {pending ? (
        <div
          role="alert"
          data-testid="keys-conflict"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              onAnswer("cancel");
            }
          }}
          className="relative flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-primary-soft py-2 pr-3 pl-4 text-[12.5px] leading-[1.4]"
        >
          <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-warning" />
          <span className="text-[17px] text-warning">
            <Glyph name="warning" />
          </span>
          <span className="min-w-[240px] flex-1 select-text" data-testid="keys-conflict-text">
            {pending.with.length === 1
              ? t("main.keys.conflictOne", { key: label(pending.chord), other: nameOf(pending.with[0]!), scope: scopeName(pending.with[0]!) })
              : t("main.keys.conflictMany", { key: label(pending.chord), others: pending.with.map((id) => `„${nameOf(id)}“ (${scopeName(id)})`).join(", ") })}
          </span>
          <span className="flex flex-none items-center gap-2">
            <Tip label={pending.with.length === 1 ? t("main.keys.takeTip", { other: nameOf(pending.with[0]!) }) : t("main.keys.takeTipMany")} fixed>
              <Button size="sm" variant="destructive" onClick={() => onAnswer("take")} data-testid="keys-take">
                {t("main.keys.take")}
              </Button>
            </Tip>
            {swap ? (
              <Tip label={t("main.keys.swapTip", { other: nameOf(pending.with[0]!), key: label(chord) })} fixed>
                <Button size="sm" onClick={() => onAnswer("swap")} data-testid="keys-swap">
                  {t("main.keys.swap")}
                </Button>
              </Tip>
            ) : null}
            <Button size="sm" ref={cancelRef} onClick={() => onAnswer("cancel")} data-testid="keys-cancel">
              {t("common.cancel")}
            </Button>
          </span>
        </div>
      ) : null}
    </div>
  );
}

function FixedRow({ fixed }: { fixed: FixedKey }) {
  const { t, language } = useI18n();
  const reason = t(`main.keys.reserved.${fixed.reason}` as MessageKey);
  const name = t(fixed.label);
  const caps = fixedKeyCaps(t, language, fixed);
  return (
    <div role="listitem" aria-label={t("main.keys.fixedName", { name, key: fixedKeyText(t, language, fixed), reason })} data-testid={fixedRowTestId(fixed.id)} className={cx(ROW_GRID, "min-h-10 border-b border-line px-1 py-1.5")}>
      <span aria-hidden="true" className="inline-flex text-[16px] text-muted">
        <Glyph name="lock" />
      </span>
      <span className="min-w-0 text-[13px]">
        <span className="block">{name}</span>
        <span className="block text-[12px] leading-[1.35] text-muted">{reason}</span>
      </span>
      <span className="block rounded-sm border border-warning px-1.5 text-center text-[11.5px] leading-[17px] font-medium whitespace-nowrap text-fg">{t("main.keys.scopeFixed")}</span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-2">
        {caps.map((parts, i) => (
          <ChordCaps key={i} parts={parts} />
        ))}
      </span>
      <span />
    </div>
  );
}
