import type { PromptData } from "./questions";

type AudioDevice = Pick<AudioContext, "state" | "resume">;
const starting = new WeakMap<AudioDevice, Promise<void>>();

// A recording can finish decoding before the device is ready. Playback
// should wait for the same resume call that the user's gesture started.
export function startAudio(audio: AudioDevice, timeout = 4000) {
  if (audio.state === "running") return Promise.resolve();
  const pending = starting.get(audio);
  if (pending) return pending;
  const ready = resumeDevice(audio, timeout).finally(() =>
    starting.delete(audio),
  );
  starting.set(audio, ready);
  return ready;
}

// With no working audio device Firefox can leave resume() pending forever.
// Keep the timeout local to audio startup, separate from the user's decision
// on the browser's microphone permission prompt.
async function resumeDevice(audio: AudioDevice, timeout: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      audio.resume(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Audio device unavailable.")),
          timeout,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const letters: Record<string, string> = {
  w: "W",
  "double you": "W",
  "double u": "W",
  "double-u": "W",
  x: "X",
  ex: "X",
  y: "Y",
  why: "Y",
  z: "Z",
  zee: "Z",
  zed: "Z",
};
const digits = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];
const tens = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

// Normalize only complete numeric answers. Preserve significant zeros
// after a decimal point, as well as the raw wording of multi-part answers.
function cardinal(text: string): string | null {
  if (/^\d+(?:\.\d+)?$/.test(text)) return text;
  const parts = text.split(/[ -]/);
  let hundreds = 0;
  if (parts[1] === "hundred") {
    const n = digits.indexOf(parts[0] ?? "");
    if (n < 1 || n > 9) return null;
    hundreds = n * 100;
    parts.splice(0, 2);
    if (!parts.length) return String(hundreds);
    if (parts[0] === "and") parts.shift();
  }
  const first = parts[0] ?? "";
  const small = digits.indexOf(first);
  if (parts.length === 1 && small >= 0) return String(hundreds + small);
  const base = tens.indexOf(first);
  if (base < 2 || parts.length > 2) return null;
  if (parts.length === 1) return String(hundreds + base * 10);
  const last = digits.indexOf(parts[1] ?? "");
  return last > 0 && last < 10 ? String(hundreds + base * 10 + last) : null;
}

function spokenNumber(text: string) {
  const sign = /^(?:negative|minus) /.test(text) ? "-" : "";
  const unsigned = text.replace(/^(?:negative|minus|plus|positive) /, "");
  const decimal = /^(?:(.+?) )?point (.+)$/.exec(unsigned);
  const n = cardinal(decimal ? (decimal[1] ?? "zero") : unsigned);
  if (n === null) return null;
  if (!decimal) return sign + n;
  if (n.includes(".")) return null;
  let fraction = "";
  for (const part of (decimal[2] ?? "").split(" ")) {
    if (/^\d+$/.test(part)) fraction += part;
    else {
      const value = part === "oh" ? 0 : digits.indexOf(part);
      if (value < 0 || value > 9) return null;
      fraction += value;
    }
  }
  return sign + n + "." + fraction;
}

function words(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[.?!]$/, "")
    .replace(/\s+/g, " ");
}

// Dictation edits the draft only. Never submit a guess or match a substring.
export function spokenAnswer(
  prompt: PromptData,
  transcript: string,
  interrupted = false,
) {
  const text = words(transcript);
  if (!text) return "";
  if (prompt.type === "multipleChoice") {
    const option = text.replace(/^(?:option|choice|(?:the )?letter) /, "");
    const letter = Object.hasOwn(letters, option) ? letters[option] : undefined;
    if (letter) return letter;
    const choice = prompt.choices.find((c) => words(c.answer) === text);
    return (
      choice?.letter ??
      (interrupted ? transcript.trim().replace(/\.$/, "").slice(0, 400) : "")
    );
  }
  return (
    spokenNumber(text) ??
    transcript
      .trim()
      .replace(/[.?!]$/, "")
      .slice(0, 400)
  );
}

// An engine can return several interpretations of a single syllable. If
// the first is unclear, accept an alternative only when it is unambiguous.
export function fromRecognition(
  prompt: PromptData,
  transcripts: string[],
  interrupted = false,
) {
  const first = spokenAnswer(prompt, transcripts[0] ?? "", interrupted);
  if (first || prompt.type !== "multipleChoice") return first;
  const choices = new Set(
    transcripts
      .slice(1)
      .map((line) => spokenAnswer(prompt, line))
      .filter(Boolean),
  );
  return choices.size === 1 ? ([...choices][0] ?? "") : "";
}

// Sound levels are in dBFS. Calibrate against a quiet room, reject short
// clicks and release only after a quiet interval. No stream leaves the device.
export type Sensitivity = "low" | "normal" | "high";

// Screen out isolated tones and broadband hiss before flagging a level
// change. The spectrum is a single short window in dB, never stored. This
// is a sound cue for the moderator, not identification of a speaker.
export function voiceBand(spectrum: Float32Array, hzPerBin: number) {
  const lo = Math.max(1, Math.ceil(140 / hzPerBin));
  const hi = Math.min(spectrum.length, Math.ceil(3400 / hzPerBin));
  if (hi <= lo) return false;
  let loudest = -Infinity,
    peak = lo;
  let total = 0,
    sumDb = 0;
  for (let i = lo; i < hi; i++) {
    const db = Math.max(-120, spectrum[i] ?? -120);
    if (db > loudest) {
      loudest = db;
      peak = i;
    }
    total += 10 ** (db / 10);
    sumDb += db;
  }
  // A flat spectrum with no prominent frequencies is usually noise.
  const n = hi - lo;
  const flatness = 10 ** (sumDb / n / 10) / (total / n);
  if (flatness > 0.32 || loudest <= -100) return false;
  // A pure note spreads across a few adjacent bins in the FFT window.
  let tone = 0;
  const radius = Math.max(2, Math.round(65 / hzPerBin));
  for (
    let i = Math.max(lo, peak - radius);
    i < Math.min(hi, peak + radius + 1);
    i++
  ) {
    tone += 10 ** (Math.max(-120, spectrum[i] ?? -120) / 10);
  }
  return tone / total < 0.985;
}

export function soundGate() {
  let started: number | undefined;
  let above: number | undefined;
  let window = "";
  let voiced = 0;
  let below: number | undefined;
  let floor = -65;
  let speaking = false;
  return (
    level: number,
    at: number,
    sensitivity: Sensitivity,
    voice = true,
    key = "",
  ) => {
    if (window !== key) {
      window = key;
      above = below = undefined;
      speaking = false;
      voiced = 0;
    }
    started ??= at;
    const calibrating = at - started < 850;
    const margin = { low: 17, normal: 12, high: 8 }[sensitivity];
    const threshold = Math.min(-12, Math.max(-60, floor) + margin);
    voiced = ((voiced << 1) | Number(voice && level >= threshold)) & 0x3f;
    if (calibrating || level < threshold) {
      floor += (Math.min(-24, level) - floor) * (calibrating ? 0.14 : 0.02);
      above = undefined;
      below ??= at;
      if (at - below > 200) speaking = false;
    } else {
      below = undefined;
      above ??= at;
    }
    // At 40 samples/s require several speech-like windows within 150 ms.
    // Allow a short consonant or gap between vowels.
    let hits = 0;
    for (let bits = voiced; bits; bits &= bits - 1) hits++;
    const onset =
      !speaking && above !== undefined && at - above >= 100 && hits >= 3;
    if (onset) speaking = true;
    return { onset, speaking, threshold, calibrating };
  };
}

export function decibels(samples: Float32Array) {
  let total = 0;
  for (const value of samples) total += value * value;
  return 10 * Math.log10(Math.max(1e-9, total / Math.max(1, samples.length)));
}
