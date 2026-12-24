// Plays the engine's sandbox program for the tests of the start (tests/unit/engine/engine-start.test.ts), run by Node:
//   silent    says nothing at all, like a sandbox program whose probe start waits until Windows has checked the engine's files
//   launched  names the level and then nothing, like an engine that Windows still checks
//   late <ms> the same, and answers the handshake after that time
import { encodeFrame, FrameDecoder } from "../../../app/src/engine/frame.ts";

const [mode, ms] = process.argv.slice(2);
if (mode !== "silent") process.stderr.write(`halfcube-engine-sandbox: level lpac pid ${process.pid} memory-mb 1024 probe-ms 10000\n`);
const decoder = new FrameDecoder();
process.stdin.on("data", (chunk) => {
  for (const frame of decoder.push(chunk)) {
    const command = JSON.parse(frame.header);
    if (mode === "late" && command.type === "hello") setTimeout(() => process.stdout.write(encodeFrame(JSON.stringify({ type: "helloResult", replyTo: command.id }))), Number(ms));
  }
});
process.stdin.on("end", () => process.exit(0));
