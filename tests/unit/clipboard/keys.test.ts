// Ctrl+C and Ctrl+V: when a key event is ours. The same rule as the Space bar (E115) and the digit keys (E89): only with the focus on the page or in the
// 3D view, never in a field, a select, a menu or a dialog.
import { describe, expect, it } from "vitest";
import { clipboardKeyAction, type ClipboardKeyEvent, type ClipboardKeyFacts } from "../../../app/src/clipboard/keys.ts";

const key = (over: Partial<ClipboardKeyEvent> = {}): ClipboardKeyEvent => ({ key: (over.code ?? "KeyV").slice(3).toLowerCase(), code: "KeyV", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, defaultPrevented: false, ...over });
const facts = (over: Partial<ClipboardKeyFacts> = {}): ClipboardKeyFacts => ({ zone: "view", keysBelongToTarget: false, inert: false, menuOpen: false, ...over });

describe("Ctrl+C and Ctrl+V", () => {
  it("copy and paste with the focus on the page or in the 3D view, by the letter the layout types (the physical key where it types no Latin letter)", () => {
    expect(clipboardKeyAction(key({ code: "KeyC" }), facts())).toBe("copy");
    expect(clipboardKeyAction(key({ code: "KeyV" }), facts())).toBe("paste");
    expect(clipboardKeyAction(key(), facts({ zone: "page" }))).toBe("paste");
    expect(clipboardKeyAction(key({ ctrlKey: false, metaKey: true }), facts())).toBe("paste");
    expect(clipboardKeyAction(key({ key: "м" }), facts())).toBe("paste");
  });

  it("never in a text field, a select, a dialog or a menu, nor on a control that has the focus (the zone other)", () => {
    expect(clipboardKeyAction(key(), facts({ keysBelongToTarget: true }))).toBeNull();
    expect(clipboardKeyAction(key(), facts({ zone: "other" }))).toBeNull();
    expect(clipboardKeyAction(key(), facts({ inert: true }))).toBeNull();
    expect(clipboardKeyAction(key(), facts({ menuOpen: true }))).toBeNull();
  });

  it("is no other shortcut: not without Ctrl, not with Shift or Alt (AltGr is Ctrl + Alt), not another key", () => {
    expect(clipboardKeyAction(key({ ctrlKey: false }), facts())).toBeNull();
    expect(clipboardKeyAction(key({ shiftKey: true }), facts())).toBeNull();
    expect(clipboardKeyAction(key({ altKey: true }), facts())).toBeNull();
    expect(clipboardKeyAction(key({ code: "KeyX" }), facts())).toBeNull();
  });

  it("pastes once per press: a key held down, an input method's key and a key an earlier handler took are not ours", () => {
    expect(clipboardKeyAction(key({ repeat: true }), facts())).toBeNull();
    expect(clipboardKeyAction(key({ isComposing: true }), facts())).toBeNull();
    expect(clipboardKeyAction(key({ defaultPrevented: true }), facts())).toBeNull();
  });
});
