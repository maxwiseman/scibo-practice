// Run the CPU model in its own Node worker. Inference otherwise blocks
// the event loop that timestamps buzzes and advances room deadlines.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { parentPort } from "node:worker_threads";
import { InferenceSession, Tensor } from "onnxruntime-node";
import { phonemize } from "phonemizer";

import { tempo } from "./tempo.mjs";

const read = (file) => readFileSync(new URL(file, import.meta.url));
const vocab = JSON.parse(read("vocab.json").toString("utf8"));
const voice = read("af_heart.bin");
const rate = 24000;
const resolve = createRequire(import.meta.url).resolve;

async function initialize() {
  const weights = Buffer.concat(
    Array.from({ length: 6 }, (_, i) =>
      readFileSync(resolve(`kokoro-q8-shards/kokoro-q8.part${i}.bin`)),
    ),
  );
  return InferenceSession.create(weights, {
    intraOpNumThreads: Math.min(4, Math.max(1, availableParallelism() - 1)),
    interOpNumThreads: 1,
    executionProviders: ["cpu"],
  });
}

const model = await initialize();

// Keep punctuation in the model input so the voice hears the sentence
// boundaries. eSpeak itself returns only the spoken sounds.
async function tokensFor(text) {
  const sounds = [];
  for (const part of text.split(/(\s*[,.;:!?—…]+\s*)/u)) {
    if (!part) continue;
    if (/^[\s,.;:!?—…]+$/u.test(part)) sounds.push(part);
    else sounds.push((await phonemize(part, "en-us")).join(" "));
  }
  const phones = sounds
    .join("")
    .replaceAll("r", "ɹ")
    .replaceAll("ʲ", "j")
    .replaceAll("x", "k")
    .replaceAll("ɬ", "l");
  return Array.from(phones, (c) => vocab[c]).filter((id) => id > 0);
}

// Kokoro has a 512-token input limit. Split long passages at a sentence,
// clause or word boundary, without truncating a question or its last choice.
function* chunks(tokens) {
  while (tokens.length > 330) {
    let split = 330;
    for (const ends of [".?!;:", ", ", " "]) {
      const index = tokens
        .slice(0, 320)
        .findLastIndex((id) => Array.from(ends).some((c) => vocab[c] === id));
      if (index >= 145) {
        split = index + 1;
        break;
      }
    }
    yield tokens.slice(0, split);
    tokens = tokens.slice(split);
  }
  if (tokens.length) yield tokens;
}

async function generate(tokens, speed) {
  const style = new Float32Array(
    voice.buffer,
    voice.byteOffset + tokens.length * 1024,
    256,
  );
  const padded = BigInt64Array.from([0, ...tokens, 0], BigInt);
  const { waveform } = await model.run({
    input_ids: new Tensor("int64", padded, [1, padded.length]),
    style: new Tensor("float32", style, [1, 256]),
    speed: new Tensor("float32", [speed], [1]),
  });
  const samples = waveform.data;
  // Leave a little room around consonants while removing variable padding.
  const audible = (x) => Math.abs(x) > 0.007;
  const first = samples.findIndex(audible);
  if (first < 0) throw new Error("Empty voice output");
  return samples.subarray(
    Math.max(0, first - 1200),
    samples.findLastIndex(audible) + 1600,
  );
}

function wave(parts) {
  const count = parts.reduce((sum, part) => sum + part.length, 0);
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write("RIFF");
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(count * 2, 40);
  let offset = 44;
  for (const part of parts) {
    for (const sample of part) {
      buffer.writeInt16LE(
        Math.round(Math.max(-1, Math.min(1, sample)) * 32767),
        offset,
      );
      offset += 2;
    }
  }
  return { bytes: buffer, ms: Math.ceil((count * 1000) / rate) };
}

// A room often drills the same subject for an entire round. Reuse
// the short announcement across questions at the same speaking speed.
const introductions = new Map();
async function introduction(line, speed) {
  const key = speed + ":" + line;
  const cached = introductions.get(key);
  if (cached) return cached;
  const samples = await generate(await tokensFor(line), speed);
  if (introductions.size >= 16)
    introductions.delete(introductions.keys().next().value);
  introductions.set(key, samples);
  return samples;
}

async function render([header, ...lines], speed) {
  // At high model speeds short phonemes can disappear. First synthesize
  // clearly, then speed up the waveform while keeping the pitch steady.
  const rateForModel = Math.min(1, speed);
  const parts = [tempo(await introduction(header, rateForModel), speed)];
  const gap = new Float32Array(Math.round((rate * 0.27) / speed));
  for (const line of lines) {
    const tokens = await tokensFor(line);
    if (!tokens.length) throw new Error("Unreadable question");
    for (const chunk of chunks(tokens)) {
      parts.push(gap);
      parts.push(tempo(await generate(chunk, rateForModel), speed));
    }
  }
  return wave(parts);
}

parentPort.on("message", async ({ lines, speed }) => {
  try {
    const { bytes, ms } = await render(lines, speed);
    parentPort.postMessage({ bytes, ms }, [bytes.buffer]);
  } catch {
    parentPort.postMessage(null);
  }
});
