import assert from "node:assert/strict";
import { test } from "node:test";

import {
  decibels,
  fromRecognition,
  soundGate,
  spokenAnswer,
  startAudio,
  voiceBand,
} from "../src/lib/voice";
import { tempo } from "../voice/tempo.mjs";
import { card } from "./fixtures";

void test("audio startup handles a missing device even when the browser never settles resume", async () => {
  const stalled = () => new Promise<void>(() => undefined);
  await startAudio({ state: "running", resume: stalled }, 5);
  await assert.rejects(
    startAudio({ state: "suspended", resume: stalled }, 5),
    /device unavailable/,
  );
  await assert.rejects(
    startAudio(
      { state: "closed", resume: () => Promise.reject(new Error("closed")) },
      5,
    ),
    /closed/,
  );
});

void test("a cached recording shares pending audio startup and permits a new attempt after failure", async () => {
  let starts = 0;
  const device = {
    state: "suspended" as const,
    resume: () => {
      starts++;
      return starts === 1
        ? new Promise<void>(() => undefined)
        : Promise.resolve();
    },
  };
  const tap = startAudio(device, 5);
  const playback = startAudio(device, 5);
  assert.equal(starts, 1);
  const results = await Promise.allSettled([tap, playback]);
  assert.ok(results.every((result) => result.status === "rejected"));
  const retry = startAudio(device);
  assert.equal(starts, 2);
  await retry;
});

void test("dictation handles common names for WXYZ, exact choices and signed numbers", () => {
  const mc = card("choices", {
    type: "multipleChoice",
    choices: [
      { letter: "W", answer: "Gamma rays" },
      { letter: "X", answer: "Visible light" },
      { letter: "Y", answer: "Microwaves" },
      { letter: "Z", answer: "Radio waves" },
    ],
  });
  for (const [phrase, choice] of [
    ["Double you.", "W"],
    ["option X", "X"],
    ["ex", "X"],
    ["the letter why", "Y"],
    ["Zed", "Z"],
    ["radio waves.", "Z"],
    ["waves", ""],
    ["the wrong answer", ""],
    ["constructor", ""],
  ] as const)
    assert.equal(spokenAnswer(mc, phrase), choice);
  assert.equal(
    spokenAnswer({ ...mc, choices: [] }, "Gamma rays.", true),
    "Gamma rays",
  );
  assert.equal(spokenAnswer(card("q"), "Negative five."), "-5");
  assert.equal(spokenAnswer(card("q"), "zero"), "0");
  assert.equal(spokenAnswer(card("q"), "The Moon"), "The Moon");
});

void test("sound gate ignores calibration, quiet and short clicks and emits once per burst", () => {
  assert.equal(decibels(new Float32Array(512)), -90);
  assert.ok(Math.abs(decibels(new Float32Array([0.1, -0.1])) + 20) < 0.01);
  const detect = soundGate();
  let count = 0;
  const feed = (from: number, to: number, db: number) => {
    for (let ms = from; ms < to; ms += 25)
      if (detect(db, ms, "normal").onset) count++;
  };
  feed(0, 1000, -63);
  feed(1000, 1050, -12);
  feed(1050, 1400, -60);
  assert.equal(count, 0);
  feed(1400, 2000, -22);
  assert.equal(count, 1);
  feed(2000, 2100, -70);
  feed(2100, 2300, -25);
  assert.equal(count, 1);
  feed(2300, 2700, -68);
  feed(2700, 3000, -20);
  assert.equal(count, 2);
});

void test("threshold adjusts to ambient noise and sensitivity", () => {
  const quiet = soundGate(),
    busy = soundGate();
  for (let ms = 0; ms < 1500; ms += 25) {
    quiet(-76, ms, "normal");
    busy(-39, ms, "normal");
  }
  assert.ok(
    quiet(-80, 1500, "normal").threshold < busy(-39, 1500, "normal").threshold,
  );
  assert.ok(
    quiet(-75, 1550, "high").threshold < quiet(-75, 1550, "low").threshold,
  );
});

void test("the mic rejects steady tones and broadband noise but allows separated speech harmonics", () => {
  const frame = new Float32Array(1024).fill(-Infinity);
  assert.equal(voiceBand(frame, 22), false);
  frame.fill(-28);
  assert.equal(voiceBand(frame, 22), false);
  frame.fill(-100);
  frame.set([-48, -31, -24, -31, -48], 20);
  assert.equal(voiceBand(frame, 22), false);
  frame.set([-56, -41, -35, -41, -56], 42);
  assert.equal(voiceBand(frame, 22), true);
});

void test("loud noise never triggers a flag and each new buzz window starts with a fresh detector", () => {
  const gate = soundGate();
  for (let t = 0; t < 1000; t += 25) gate(-68, t, "normal", false, "test");
  for (let t = 1000; t < 1600; t += 25)
    assert.equal(gate(-20, t, "normal", false, "test").onset, false);
  for (let t = 1600; t < 1700; t += 25) gate(-20, t, "normal", true, "test");
  assert.equal(gate(-20, 1700, "normal", true, "test").speaking, true);
  assert.equal(gate(-20, 6400, "normal", true, "new").speaking, false);
  for (let t = 6425; t < 6500; t += 25)
    assert.equal(gate(-20, t, "normal", true, "new").onset, false);
  assert.equal(gate(-20, 6500, "normal", true, "new").onset, true);
});

void test("dictated decimals retain their precision and numeric words keep their signs", () => {
  const q = card("numbers");
  for (const [phrase, draft] of [
    ["negative thirty-two", "-32"],
    ["one hundred and five", "105"],
    ["Minus 12.5.", "-12.5"],
    ["point oh five", "0.05"],
    ["zero point zero nine zero", "0.090"],
    ["twenty four point 06", "24.06"],
    ["two and three", "two and three"],
    ["one half", "one half"],
    ["negative ion", "negative ion"],
    ["Carbon dioxide.", "Carbon dioxide"],
  ] as const)
    assert.equal(spokenAnswer(q, phrase), draft);
});

void test("ambiguous letter alternatives never pick a winner or override an exact first choice", () => {
  const q = card("alternatives", { type: "multipleChoice" });
  assert.equal(fromRecognition(q, ["What?", "double-u", "W"]), "W");
  assert.equal(fromRecognition(q, ["What?", "ex", "W"]), "");
  assert.equal(fromRecognition(q, ["Why.", "X", "W"]), "Y");
  assert.equal(fromRecognition(q, ["Gamma rays", "X"], true), "Gamma rays");
  assert.equal(fromRecognition(q, []), "");
  assert.equal(fromRecognition(card("short"), ["Zinc", "Z"]), "Zinc");
});

void test("fast narration preserves pitch and duration without clipping or dropping silent gaps", () => {
  const frequency = 200;
  const samples = Float32Array.from(
    { length: 24000 },
    (_, i) => 0.6 * Math.sin((i * Math.PI * 2 * frequency) / 24000),
  );
  assert.equal(tempo(samples, 1), samples);
  assert.equal(tempo(samples, 0.75), samples);
  for (const speed of [1.15, 1.25, 1.5]) {
    const fast = tempo(samples, speed) as Float32Array;
    assert.equal(fast.length, Math.round(samples.length / speed));
    assert.ok(fast.every((value) => Math.abs(value) <= 0.601));
    const crossings = fast.reduce(
      (sum, value, i) => sum + Number(value > 0 && (fast[i - 1] ?? 0) <= 0),
      0,
    );
    assert.ok(Math.abs(crossings * speed - frequency) < 4);
    const quiet = tempo(new Float32Array(24000), speed) as Float32Array;
    assert.equal(quiet.length, fast.length);
    assert.ok(quiet.every((value) => value === 0));
  }
});
