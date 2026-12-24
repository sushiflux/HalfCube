// Plays an engine that a foreign file took over, for tests/unit/engine/hostile-engine.test.ts, run by Node. It answers the handshake like the real one and a
// model.sync with a header of the size given as second argument (MiB), full of empty objects, which are the slowest to parse:
//   answer    the answer to the request
//   formless  a message that does not begin like an answer
//   host      an answer to a request of the main process itself
//   cancel    the answer to a cancel
import { encodeFrame, FrameDecoder } from "../../../app/src/engine/frame.ts";

const [mode, size] = process.argv.slice(2);
process.stderr.write(`halfcube-engine-sandbox: level lpac pid ${process.pid} memory-mb 1024 probe-ms 1\n`);
const say = (header) => process.stdout.write(encodeFrame(header));
const starts = {
  answer: (id) => `{"type":"modelResult","replyTo":${id},`,
  formless: () => "{",
  host: () => `{"type":"loadStepsResult","replyTo":2147483000,`,
  cancel: (id) => `{"type":"cancelResult","replyTo":${id},`,
};

const decoder = new FrameDecoder();
process.stdin.on("data", (chunk) => {
  for (const { header } of decoder.push(chunk)) {
    const { type, id } = JSON.parse(header);
    if (type === "hello") say(JSON.stringify({ type: "helloResult", replyTo: id }));
    if (type === "ping") say(JSON.stringify({ type: "pong", replyTo: id }));
    if (type === "model.sync") say(`${starts[mode](id)}"bodies":[${"{},".repeat((Number(size) * 1_048_576) / 3)}{}]}`);
  }
});
process.stdin.on("end", () => process.exit(0));
process.stdout.on("error", () => process.exit(0));
