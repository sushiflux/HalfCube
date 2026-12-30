// Plays a picture program that a foreign file took over, for tests/unit/render/hostile-program.test.ts, run by Node. It gets ready like an honest one and
// answers each picture asked for with:
//   header    a frame that announces a header longer than any answer has, and nothing more
//   payload   a frame that announces more pixels than a picture can have, and nothing more
//   messages  progress without end
//   previews  60 pictures of the right size at once, then the result
//   size      a picture of another size than the one asked for
//   stranger  a picture nobody asked for, then the result
import { encodeFrame, FrameDecoder } from "../../../app/src/engine/frame.ts";

const mode = process.argv[2];
process.stderr.write(`halfcube-engine-sandbox: level lpac pid ${process.pid} memory-mb 1024 probe-ms 1\n`);
const say = (message, payload) => process.stdout.write(encodeFrame(JSON.stringify(message), payload));
const announce = (headerBytes, payloadBytes) => {
  const prefix = encodeFrame("").slice(0, 16);
  new DataView(prefix.buffer).setUint32(4, headerBytes, true);
  new DataView(prefix.buffer).setUint32(8, payloadBytes, true);
  process.stdout.write(prefix);
};
const picture = (type, job, { width, height }, more = {}) => say({ type, job, size: { width, height }, samples: 1, pixels: { offset: 0, byteLength: width * height * 4 }, ...more }, new Uint8Array(width * height * 4));
const result = (job, size) => picture("result", job, size, { seconds: 1, end: "samples", device: "Test" });

const answers = {
  header: () => announce(262_145, 0),
  payload: () => announce(2, 134_217_729),
  messages: ({ job }) => setInterval(() => { for (let i = 0; i < 500; i++) say({ type: "progress", job, phase: "rendering", samples: 1, part: 0.5 }); }, 1),
  previews: ({ job, size }) => { for (let i = 0; i < 60; i++) picture("preview", job, size); result(job, size); },
  size: ({ job, size }) => result(job, { width: size.width * 2, height: size.height }),
  stranger: ({ job, size }) => { picture("preview", job + 1, size); result(job, size); },
};

const decoder = new FrameDecoder();
process.stdin.on("data", (chunk) => {
  for (const { header } of decoder.push(chunk)) {
    const message = JSON.parse(header);
    if (message.type === "hello") say({ type: "ready", program: "stand-in", version: "test", revision: "test", protocolVersion: message.protocolVersion, devices: [{ id: "cpu", kind: "cpu", name: "Test", usable: true }] });
    if (message.type === "ping") say({ type: "pong", id: message.id });
    if (message.type === "render") answers[mode](message);
  }
});
process.stdin.on("end", () => process.exit(0));
process.stdout.on("error", () => process.exit(0));
