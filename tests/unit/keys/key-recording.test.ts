// Recording a key (keys/key-recording.ts): while a row records, the key press reaches the page and no other key handler; the keyup of a taken key
// is swallowed too, also after the recording ended; without a recording every key passes untouched.
import { describe, expect, it } from "vitest";
import { installKeyRecording, isRecordingKeys, recordKeys } from "../../../app/src/keys/key-recording.ts";

// A key event in Node: an Event with the fields a KeyboardEvent has.
const keyEvent = (type: string, key: string, code: string) => Object.assign(new Event(type, { cancelable: true }), { key, code }) as unknown as KeyboardEvent;

const target = new EventTarget();
installKeyRecording(target as unknown as Window);
const seen: string[] = [];
target.addEventListener("keydown", (e) => seen.push(`down ${(e as KeyboardEvent).key}`));
target.addEventListener("keyup", (e) => seen.push(`up ${(e as KeyboardEvent).key}`));

describe("recording a key", () => {
  it("hands the key press to the page only and swallows its keyup, also after the recording ended", () => {
    seen.length = 0;
    const got: string[] = [];
    const stop = recordKeys((e) => got.push(e.key));
    expect(isRecordingKeys()).toBe(true);
    const down = keyEvent("keydown", " ", "Space");
    target.dispatchEvent(down);
    stop();
    expect(isRecordingKeys()).toBe(false);
    target.dispatchEvent(keyEvent("keyup", " ", "Space"));
    expect([got, seen, down.defaultPrevented]).toEqual([[" "], [], true]);
  });

  it("lets every key through without a recording", () => {
    seen.length = 0;
    target.dispatchEvent(keyEvent("keydown", "e", "KeyE"));
    target.dispatchEvent(keyEvent("keyup", "e", "KeyE"));
    expect(seen).toEqual(["down e", "up e"]);
  });

  it("a new recording replaces the old one; the old stop function does not end it", () => {
    const first: string[] = [];
    const second: string[] = [];
    const stopFirst = recordKeys((e) => first.push(e.key));
    const stopSecond = recordKeys((e) => second.push(e.key));
    stopFirst();
    target.dispatchEvent(keyEvent("keydown", "h", "KeyH"));
    stopSecond();
    target.dispatchEvent(keyEvent("keyup", "h", "KeyH"));
    expect([first, second]).toEqual([[], ["h"]]);
  });
});
