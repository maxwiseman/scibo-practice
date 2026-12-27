import assert from "node:assert/strict";
import { test } from "node:test";

import type { Attempt, Profile, Settings } from "../src/lib/progress";
import type { Run } from "../src/lib/solo";
import { additions, parseProfile, serializeProfile } from "../src/lib/backup";
import { listeningGaps } from "../src/lib/insights";
import {
  chooseNext,
  defaultSettings,
  focusTopic,
  scoreRows,
  summarize,
} from "../src/lib/progress";
import { readingLength, readThrough, words } from "../src/lib/questions";
import { buzzPoint, buzzToken } from "../src/lib/reading";
import { defaultRules } from "../src/lib/room/types";
import {
  advance,
  clockState,
  earnedBonus,
  launch,
  poolRequest,
  selectPool,
  startSet,
  turnKey,
} from "../src/lib/solo";
import { spokenAnswer } from "../src/lib/voice";
import { attempt, card, history } from "./fixtures";

const paired: Settings = {
  ...defaultSettings,
  kind: "tossup",
  paired: true,
  clock: "buzzer",
  mode: "ordered",
  packet: "starter/1",
};
const tossup = card("starter-tossup");
const bonus = card("starter-bonus", {
  bonus: true,
  type: "multipleChoice",
  answer: "X",
  choices: ["W", "X", "Y", "Z"].map((letter) => ({
    letter,
    answer: "Choice " + letter,
  })),
});
const selection = {
  pool: [tossup],
  bonuses: { [tossup.id]: bonus },
  starter: true,
};

void test("a scrimmage awards the last bonus separately, permits corrections and keeps round numbers stable", async () => {
  const options: Settings = { ...paired, format: "shortAnswer" };
  const run = await startSet(
    options,
    history(),
    new AbortController().signal,
    undefined,
    selection,
  );
  assert.equal(run.limit, 1);
  const first = {
    ...attempt(tossup, "correct"),
    id: turnKey(run),
    session: run.id,
  };
  assert.deepEqual(earnedBonus(run, first), bonus);
  for (const outcome of [
    "incorrect",
    "timeout",
    "revealed",
    "skipped",
  ] as const) {
    const changed = { ...first, outcome };
    assert.equal(advance(run, history(changed), [changed]).finished, true);
    assert.equal(earnedBonus(run, changed), undefined);
  }
  const second = advance(
    {
      ...run,
      buzz: 100,
      readingDone: 120,
      response: "draft",
      buzzOffset: 30,
      buzzWord: 3,
    },
    history(first),
    [first],
  );
  assert.equal(second.index, 0);
  assert.notEqual(turnKey(second), first.id);
  assert.equal(second.current, bonus);
  assert.equal(second.buzz, undefined);
  assert.equal(second.buzzOffset, undefined);
  assert.equal(second.buzzWord, undefined);
  assert.equal(second.readingDone, undefined);
  assert.equal(second.response, "");
  assert.equal(clockState(second, second.started).needsBuzz, false);
  const both = [
    first,
    { ...attempt(bonus, "correct", 1), id: turnKey(second) },
  ];
  assert.equal(summarize(both).score, 14);
  assert.equal(advance(second, history(...both), both).finished, true);
});

void test("a mixed outcome scrimmage counts toss-ups, never repeats the same pairing, and skips hidden partners", async () => {
  const next = card("starter-more", { number: 3 }),
    other = card("starter-other", { number: 3, bonus: true });
  const pool = {
    pool: [tossup, next],
    bonuses: { [tossup.id]: bonus, [next.id]: other },
    starter: true,
  };
  const visible = selectPool(pool, paired, { ...history(), hidden: [bonus] });
  assert.deepEqual(visible.pool, [next]);
  assert.deepEqual(visible.bonuses, { [next.id]: other });
  assert.equal(
    selectPool({ ...pool, bonuses: {} }, paired, history()).pool.length,
    0,
  );
  const run = await startSet(
    paired,
    history(),
    new AbortController().signal,
    undefined,
    pool,
  );
  const missed = { ...attempt(run.current, "incorrect"), id: turnKey(run) };
  const nextTossup = advance(run, history(missed), [missed]);
  assert.equal(nextTossup.current, next);
  assert.equal(nextTossup.index, 1);
  const right = { ...attempt(next, "correct"), id: turnKey(nextTossup) };
  assert.equal(
    advance(nextTossup, history(missed, right), [missed, right]).current,
    other,
  );
  assert.equal(poolRequest({ ...paired, mode: "saved" }, []), null);
  assert.equal(
    poolRequest({ ...paired, speed: 300 }, []),
    poolRequest(paired, []),
  );
  assert.notEqual(
    poolRequest({ ...paired, paired: false }, []),
    poolRequest(paired, []),
  );
});

void test("adaptive scrimmages cannot inject an unpaired review from a previous set", () => {
  const old = attempt(card("orphan"), "incorrect");
  const round = [
    attempt(card("a"), "correct", 1),
    attempt(card("b"), "correct", 2),
  ];
  const profile = history(old, ...round);
  assert.equal(
    chooseNext(
      [tossup],
      { ...paired, mode: "adaptive", packet: undefined },
      profile,
      round,
    ),
    tossup,
  );
});

void test("buzz review includes math tokens, choice letters and choice text and preserves the rendered word on freeze", () => {
  const q = { ...bonus, bonus: false, prompt: "Find $x + y$ now." };
  const words = { speed: 120, reading: "words" as const };
  assert.equal(buzzToken(q, 2), "$x + y$");
  assert.equal(buzzToken(q, 4), "W");
  assert.equal(buzzToken(q, 5), "Choice");
  assert.equal(buzzToken(q, 7), "X");
  assert.equal(buzzToken(q, readingLength(q)), "Z");
  assert.equal(buzzToken(q, readingLength(q) + 1), undefined);
  assert.deepEqual(buzzPoint(q, words, 1500, true), { ms: 1500, word: 4 });
  assert.deepEqual(buzzPoint(q, words, 25000, false), { ms: 25000 });
  assert.deepEqual(buzzPoint(q, { speed: 210, reading: "audio" }, 3041, true), {
    ms: 3041,
    speed: 210,
  });
  const run: Run = {
    settings: { ...defaultSettings, ...words, clock: "buzzer" },
    current: q,
    started: 5000,
    index: 0,
    limit: 1,
    buzz: 6500,
    buzzWord: 3,
    id: "a",
    pool: [q],
    starter: false,
    response: "",
  };
  assert.equal(clockState(run, 9900).visible.choices.length, 0);
});

void test("a topic recommendation needs several attempts, and listening gaps compare like conditions", () => {
  const written = Array.from(
    { length: 5 },
    (_, i): Attempt => ({
      ...attempt(card("w" + i), "correct", i),
      reading: "instant",
      pace: "timed",
    }),
  );
  const spoken = Array.from(
    { length: 5 },
    (_, i): Attempt => ({
      ...attempt(card("s" + i), i < 2 ? "timeout" : "correct", i + 6),
      reading: "audio",
      pace: "timed",
    }),
  );
  assert.equal(focusTopic(spoken.slice(0, 1)), undefined);
  assert.equal(focusTopic(spoken)?.topic, "physics");
  assert.deepEqual(listeningGaps([...written, ...spoken]), [
    { topic: "physics", reading: 100, listening: 60, gap: 40, count: 5 },
  ]);
  assert.deepEqual(listeningGaps([...written, ...spoken.slice(0, 4)]), []);
  for (const patch of [
    { reading: undefined },
    { reading: "words" as const },
    { pace: "untimed" as const },
    { mode: "multiplayer" as const },
    { question: bonus },
    { outcome: "skipped" as const },
  ]) {
    assert.deepEqual(
      listeningGaps([...written, ...spoken.map((a) => ({ ...a, ...patch }))]),
      [],
    );
  }
  const scores = scoreRows(
    [...written, ...spoken, attempt(card("old"), "incorrect")],
    "reading",
    defaultSettings,
  );
  assert.equal(scores.find((s) => s.reading === "audio")?.total, 5);
  assert.equal(scores.find((s) => s.reading === "instant")?.accuracy, 100);
  const drill = launch(
    new URLSearchParams(
      "drill=adaptive&topic=physics&reading=audio&length=5&kind=bonus&format=shortAnswer",
    ),
  ).settings;
  assert.deepEqual(
    [drill.reading, drill.length, drill.kind, drill.format, drill.topics],
    ["audio", 5, "bonus", "shortAnswer", ["physics"]],
  );
});

void test("named drills, room rules, timing and local reports round trip without credentials or unsafe values", () => {
  const profile: Profile = {
    ...history({
      ...attempt(tossup, "incorrect"),
      reading: "audio",
      pace: "buzzer",
      buzz: { ms: 4810, speed: 120 },
    }),
    reports: [
      {
        id: tossup.id,
        question: tossup,
        issue: "math",
        note: "Missing symbol",
        at: 1,
      },
    ],
    presets: [
      {
        id: "1",
        name: "After school",
        type: "room",
        settings: defaultRules,
        at: 2,
      },
      {
        id: "2",
        name: "Quick drill",
        type: "practice",
        settings: paired,
        at: 3,
      },
    ],
  };
  const copy = parseProfile(serializeProfile(profile));
  assert.deepEqual(copy, profile);
  assert.deepEqual(additions(history(), copy), profile);
  assert.deepEqual(additions(copy, copy), {
    ...history(),
    reports: [],
    presets: [],
  });
  for (const patch of [
    {
      presets: [
        { ...copy.presets?.[1], settings: { ...paired, kind: "bonus" } },
      ],
    },
    { reports: [{ ...copy.reports?.[0], issue: "unknown" }] },
    { reports: [{ ...copy.reports?.[0], id: "alien" }] },
    { attempts: [{ ...copy.attempts[0], buzz: { ms: -1 } }] },
  ]) {
    assert.throws(() =>
      parseProfile(
        JSON.stringify({
          app: "scibo-practice",
          version: 1,
          ...profile,
          ...patch,
        }),
      ),
    );
  }
});

void test("word-by-word reading and buzz review keep delimited expressions intact", () => {
  for (const expression of [
    "$x + y$",
    "$$x + y$$",
    "\\(x + y\\)",
    "\\[x + y\\]",
  ]) {
    const q = card("equation", {
      prompt: "Evaluate " + expression + ", then continue.",
    });
    assert.deepEqual(words(q.prompt), [
      "Evaluate",
      expression + ",",
      "then",
      "continue.",
    ]);
    assert.equal(readThrough(q, 2).prompt, "Evaluate " + expression + ",");
    assert.equal(buzzToken(q, 2), expression + ",");
  }
});
void test("dictated answers stay within the same limits as typing and backups", () => {
  const long = "test ".repeat(100);
  assert.equal(spokenAnswer(tossup, long).length, 400);
  assert.equal(spokenAnswer(bonus, long, true).length, 400);
  assert.equal(spokenAnswer(bonus, long), "");
});
void test("an empty paired bank never substitutes an unrelated due toss-up", async () => {
  const old = attempt(tossup, "incorrect", 1);
  await assert.rejects(
    startSet(
      { ...paired, packet: undefined, mode: "adaptive" },
      history(old),
      new AbortController().signal,
      undefined,
      { ...selection, bonuses: {} },
    ),
    /No paired toss-ups/,
  );
});
