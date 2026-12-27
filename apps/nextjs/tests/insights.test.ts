import assert from "node:assert/strict";
import { test } from "node:test";

import type { Attempt, Outcome } from "../src/lib/progress";
import type { Filters, Question } from "../src/lib/questions";
import { listeningGaps } from "../src/lib/insights";
import {
  chooseNext,
  defaultSettings,
  focusTopic,
  missed,
  scoreRows,
  summarize,
} from "../src/lib/progress";
import { attempt, card, history } from "./fixtures";

function sample(
  count: number,
  reading: Attempt["reading"],
  misses: number,
  prefix: string,
  question: Partial<Question> = {},
  miss: Outcome = "incorrect",
) {
  return Array.from(
    { length: count },
    (_, i): Attempt => ({
      ...attempt(card(prefix + i, question), i < misses ? miss : "correct", i),
      reading,
      pace: "timed",
    }),
  );
}

void test("a retry or a single timeout can prompt a review without suggesting a weak subject", () => {
  const base = sample(5, "audio", 1, "a", {}, "timeout");
  const retries = sample(20, "audio", 20, "duplicates", {
    prompt: " WHAT is the answer   to question a0? ",
  });
  const all = [...base, ...retries];
  assert.equal(focusTopic(base), undefined);
  assert.equal(focusTopic(all), undefined);
  assert.equal(missed(all).length, 1);
  assert.equal(summarize(all).total, 25);
  assert.equal(summarize(all).correct, 4);
  const other = sample(1, "words", 1, "b", {}, "timeout");
  assert.equal(focusTopic([...all, ...other])?.total, 6);
  assert.equal(
    focusTopic([...all, ...other, attempt(card("a0"), "correct")]),
    undefined,
  );
});

void test("focus uses recent questions, skips unattempted reveals and finds an eligible alternative", () => {
  const old = sample(40, "instant", 40, "stale");
  const improved = sample(10, "instant", 1, "recent");
  const reveals = sample(15, "words", 15, "revealed", {}, "revealed");
  const emerging = sample(5, "words", 2, "bio", { topic: "biology" });
  assert.equal(focusTopic([...old, ...improved, ...reveals]), undefined);
  const focus = focusTopic([...old, ...improved, ...reveals, ...emerging]);
  assert.equal(focus?.topic, "biology");
  assert.equal(focus.correct, 3);
  assert.equal(focus.total, 5);
});

void test("adaptive draws do not mistake retry volume for weaker topic or format skills", () => {
  const pool = [
    card("bio", { topic: "biology" }),
    card("physics"),
    card("bonus", { bonus: true }),
  ];
  const base = sample(5, "instant", 0, "known");
  function draws(count: number) {
    const retries = sample(count, "instant", count, "retry", {
      prompt: "One tricky problem",
      bonus: true,
    });
    const profile = history(...base, ...retries);
    return Array.from(
      { length: 100 },
      (_, i) =>
        chooseNext(pool, defaultSettings, profile, [], () => i / 100)?.id,
    );
  }
  assert.deepEqual(draws(40), draws(1));
});

void test("a due scrimmage retry uses the current packet's corrected key", () => {
  const old = attempt(card("reimport"), "incorrect");
  const updated = { ...old.question, answer: "2.5" };
  const round = sample(2, "instant", 0, "round");
  const result = chooseNext(
    [updated, card("unseen")],
    { ...defaultSettings, paired: true, kind: "tossup" },
    history(old, ...round),
    round,
  );
  assert.equal(result, updated);
});

void test("listening advice needs independent evidence beyond one extra timeout", () => {
  const text = sample(5, "instant", 0, "text");
  const timeout = sample(5, "audio", 1, "listen", {}, "timeout");
  assert.deepEqual(listeningGaps([...text, ...timeout]), []);
  const repeated = sample(50, "audio", 50, "retries", {
    prompt: "One difficult question",
  });
  assert.deepEqual(listeningGaps([...text, ...repeated]), []);
  const several = sample(5, "audio", 2, "listen");
  assert.equal(listeningGaps([...text, ...several])[0]?.gap, 40);
  const fixed = sample(1, "audio", 0, "listen");
  assert.deepEqual(listeningGaps([...text, ...several, ...fixed]), []);
  const full = [...sample(10, "words", 0, "w"), ...sample(10, "audio", 2, "a")];
  assert.equal(listeningGaps(full)[0]?.gap, 20);
  const smallerGap = [
    ...full,
    ...sample(1, "instant", 0, "more-text"),
    ...sample(1, "audio", 0, "more-audio"),
  ];
  assert.deepEqual(listeningGaps(smallerGap), []);
});

void test("reading and listening comparisons balance format, question type and pace before summarizing", () => {
  const written = [
    ...sample(8, "instant", 5, "text"),
    ...sample(2, "words", 0, "text-bonus", { bonus: true }),
    ...sample(10, "instant", 10, "irrelevant", { type: "multipleChoice" }),
  ];
  const spoken = [
    ...sample(3, "audio", 1, "listen"),
    ...sample(2, "audio", 1, "listen-bonus", { bonus: true }),
  ];
  const mismatched = sample(8, "audio", 8, "buzzer").map((a) => ({
    ...a,
    pace: "buzzer" as const,
  }));
  assert.deepEqual(listeningGaps([...written, ...spoken, ...mismatched]), [
    { topic: "physics", reading: 100, listening: 60, count: 5, gap: 40 },
  ]);
  const recent = sample(40, "audio", 0, "new", {
    type: "multipleChoice",
    bonus: true,
  });
  assert.deepEqual(listeningGaps([...written, ...spoken, ...recent]), []);
});

void test("reading breakdowns respect specialist filters and never infer a mode for an older answer", () => {
  const attempts = [
    ...sample(3, "audio", 1, "listen"),
    ...sample(1, "audio", 1, "other-subject", { topic: "math" }),
    ...sample(4, "instant", 2, "other-kind", { bonus: true }),
    ...sample(2, "words", 0, "other-format", { type: "multipleChoice" }),
    ...sample(1, undefined, 0, "before-mode-history"),
  ];
  const filters: Filters = {
    kind: "tossup",
    format: "shortAnswer",
    topics: ["physics"],
  };
  const reading = scoreRows(attempts, "reading", filters);
  assert.deepEqual(
    reading.map((row) => row.total),
    [0, 0, 3],
  );
  assert.equal(scoreRows(attempts, "topic", filters)[0]?.total, 4);
});
