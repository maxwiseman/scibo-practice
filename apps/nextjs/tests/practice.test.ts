import assert from "node:assert/strict";
import { test } from "node:test";

import type { Run } from "../src/lib/solo";
import { filtersSchema } from "../src/lib/filters";
import { isCorrect } from "../src/lib/grading";
import { delimitedMath } from "../src/lib/notation";
import { readingLines, readMath } from "../src/lib/playback";
import {
  byTopic,
  candidates,
  chooseNext,
  defaultSettings,
  missed,
  scoreRows,
  summarize,
  weakest,
} from "../src/lib/progress";
import {
  allTopics,
  matches,
  packetName,
  packetOf,
  packetOrder,
  readingLength,
  readThrough,
} from "../src/lib/questions";
import { audioPrompt, readingMode } from "../src/lib/reading";
import {
  advance,
  clockState,
  finishReading,
  launch,
  repeatBonus,
  resume,
} from "../src/lib/solo";
import { parseQuestion } from "../src/server/bank";
import { spokenLines } from "../src/server/notation";
import { starter } from "../src/server/starter";
import { attempt, card, history } from "./fixtures";

const imported = {
  id: "1",
  valid: true,
  topic: "math",
  type: "multipleChoice",
  number: 1,
  question: "Original import",
  bonus: false,
  html_url: "https://example.org/packet.pdf#page=1",
  answer: ["Z", "W", "Y", "X"].map((letter) => ({
    letter,
    answer: "Choice " + letter,
    correct: letter === "X",
  })),
};

void test("imports accept both prompt columns and sort W to Z without leaking correct flags", () => {
  const q = parseQuestion(imported);
  assert.ok(q);
  assert.equal(q.prompt, imported.question);
  assert.equal(q.answer, "X");
  assert.equal(q.source, imported.html_url);
  assert.deepEqual(
    q.choices.map((c) => c.letter),
    ["W", "X", "Y", "Z"],
  );
  assert.equal("correct" in (q.choices[0] ?? {}), false);
  const newer = parseQuestion({
    ...imported,
    question: null,
    prompt: "New",
    type: "shortAnswer",
    answer: "2",
  });
  assert.equal(newer?.prompt, "New");
  assert.equal(
    parseQuestion({ ...imported, html_url: "javascript:alert(1)" })?.source,
    "",
  );
});

void test("rejects empty, invalid, ambiguous and duplicate choices", () => {
  for (const patch of [
    { valid: false },
    { question: " " },
    { type: "shortAnswer" },
    { answer: "Z" },
    { answer: imported.answer.slice(1) },
    { answer: imported.answer.map((c) => ({ ...c, correct: true })) },
    { answer: imported.answer.map((c) => ({ ...c, correct: false })) },
    { answer: imported.answer.map((c) => ({ ...c, letter: "X" })) },
    { answer: imported.answer.map((c) => ({ ...c, answer: "" })) },
  ])
    assert.equal(parseQuestion({ ...imported, ...patch }), undefined);
});

void test("the starter packet covers every topic, format and kind with matching partners", () => {
  assert.equal(new Set(starter.map((q) => q.id)).size, starter.length);
  for (const topic of allTopics) {
    for (const type of ["shortAnswer", "multipleChoice"] as const) {
      for (const bonus of [true, false]) {
        const q = starter.find(
          (row) =>
            row.topic === topic && row.type === type && row.bonus === bonus,
        );
        assert.ok(q, [topic, type, bonus].join(" "));
        assert.equal(
          starter.filter(
            (row) =>
              row.number === q.number &&
              row.topic === topic &&
              row.bonus !== bonus,
          ).length,
          1,
        );
      }
    }
  }
});

void test("answer checking respects exact letters, accepted alternatives, math and signs", () => {
  const q = parseQuestion(imported);
  assert.ok(q);
  assert.ok(isCorrect(q, " x "));
  assert.ok(isCorrect(q, "Choice X"));
  assert.ok(isCorrect(q, "X) Choice X"));
  assert.equal(isCorrect(q, "Y) Choice X"), false);
  assert.equal(isCorrect(q, "X) Choice Y"), false);
  assert.equal(isCorrect(q, "Choice"), false);
  for (const [answer, response, expected] of [
    ["$\\frac{1}{4}$", "0.25", true],
    ["0.25", "2.5 × 10^-1", true],
    ["0.25", "-1/4", false],
    ["0.25", "1/0", false],
    ["Ohm (accept: ohms or Ω)", " OHMS ", true],
    ["Ohm [also accept Ω]", "Ω", true],
    ["Isotope (do not accept isomer)", "isomer", false],
    ["isotopes", "iso", false],
    ["$H_2O$", "H₂O", true],
    ["H2O", "H2O2", false],
    ["the mitochondrion", "Mitochondrion.", true],
    ["x²", "x^2", true],
    ["ICE (ACCEPT: WATER ICE; DO NOT ACCEPT: WATER)", "water ice", true],
    ["ICE (ACCEPT: WATER ICE; DO NOT ACCEPT: WATER)", "water", false],
    ["Enzyme (ALSO ACCEPT: PFK, PFK-1)", "pfk", true],
    ["2, 1, 4, 3 (ACCEPT: A, B, D, C)", "A", false],
    ["2, 1, 4, 3 (ACCEPT: A, B, D, C)", "a,b,d,c", true],
    ["0.06 (ACCEPT: \\frac{3}{50} \\text{ or } 6\\%)", "6%", true],
    ["a + b", "+ b", false],
    ["5!", "5", false],
    ["10^{-2}", "0.01", true],
    ["\\frac{1}{x+1}", "1/x+1", false],
    ["1, 234", "1234", false],
    ["1,000", "1000", true],
    ["-3", "−3", true],
    ["10 m", "10", false],
  ] as const)
    assert.equal(
      isCorrect(card("q", { answer }), response),
      expected,
      [answer, response].join(" / "),
    );
});

void test("reading pauses on a choice letter and never exposes the key or half a formula", () => {
  const q = card("a", {
    prompt: "Solve $x + 2$ please",
    choices: [{ letter: "W", answer: "one two" }],
  });
  assert.equal(readingLength(q), 6);
  assert.equal(readThrough(q, 2).prompt, "Solve $x + 2$");
  assert.equal(readThrough(q, -2).prompt, "");
  assert.deepEqual(readThrough(q, 4).choices, [{ letter: "W", answer: "" }]);
  const shown = readThrough(q, Infinity);
  assert.deepEqual(shown.choices, q.choices);
  assert.ok(
    !("answer" in shown) &&
      !("id" in shown) &&
      !("source" in shown) &&
      !("explanation" in shown),
  );
});

void test("a drill link applies all three filters to every mode, including prior misses", () => {
  const { settings } = launch(
    new URLSearchParams(
      "drill=adaptive&kind=bonus&format=multipleChoice&topic=biology",
    ),
  );
  const pool = starter.filter((q) => matches(q, settings));
  assert.ok(pool.length);
  for (const q of pool) {
    assert.equal(q.topic, "biology");
    assert.equal(q.type, "multipleChoice");
    assert.equal(q.bonus, true);
  }
  assert.equal(
    filtersSchema.safeParse({ ...settings, topics: [] }).success,
    false,
  );
  assert.equal(
    filtersSchema.safeParse({ ...settings, topics: ["fiction"] }).success,
    false,
  );
  const profile = history(...starter.map((q, i) => attempt(q, "incorrect", i)));
  profile.saved = starter;
  for (const mode of ["adaptive", "shuffle", "missed", "saved"] as const) {
    assert.deepEqual(candidates(starter, { ...settings, mode }, profile), pool);
    assert.deepEqual(
      candidates(starter, { ...settings, mode }, { ...profile, hidden: pool }),
      [],
    );
  }
});

void test("scores use 4 / 10, ignore skips and clear misses only on a successful retry", () => {
  const a = card("one"),
    b = card("two", { bonus: true });
  const attempts = [
    attempt(a, "revealed"),
    attempt(a, "skipped", 1),
    attempt(b, "correct", 2),
    attempt(a, "timeout", 3),
    attempt(b, "correct", 4),
    attempt(a, "correct", 5),
  ];
  assert.deepEqual(summarize(attempts), {
    total: 5,
    correct: 3,
    accuracy: 60,
    skipped: 1,
    score: 24,
    possible: 32,
    seconds: 2.4,
    best: 2,
    streak: 2,
  });
  assert.equal(missed(attempts.slice(0, 2)).length, 1);
  assert.equal(missed(attempts.slice(0, 4))[0]?.outcome, "timeout");
  assert.deepEqual(missed(attempts), []);
  assert.equal(summarize([]).accuracy, null);
});

void test("adaptive practice favors weaker topics even with an uneven bank, then relearns", () => {
  const bio = card("bio", { topic: "biology" });
  const physics = card("physics");
  const attempts = Array.from({ length: 20 }, (_, i) =>
    i % 2 === 0 ? attempt(physics, "correct", i) : attempt(bio, "incorrect", i),
  );
  const profile = history(...attempts);
  const pool = [
    card("new", { topic: "biology" }),
    ...Array.from({ length: 40 }, (_, i) => card(String(i))),
  ];
  let biology = 0;
  for (let n = 0; n < 100; n++) {
    const next = chooseNext(pool, defaultSettings, profile, [], () => n / 100);
    if (next?.topic === "biology") biology++;
  }
  assert.ok(biology > 70 && biology < 100);
  assert.equal(weakest(attempts)?.topic, "biology");
  const improved = [
    ...attempts,
    ...Array.from({ length: 16 }, (_, i) => attempt(bio, "correct", 20 + i)),
    attempt(physics, "incorrect", 36),
  ];
  assert.equal(weakest(improved)?.topic, "physics");
  assert.equal(byTopic(improved).find((s) => s.topic === "biology")?.trend, 40);
});

void test("adaptive reviews are spaced, stay within filters and never repeat a prompt inside a set", () => {
  const error = attempt(card("x"), "incorrect");
  const round = [
    attempt(card("a"), "correct", 1),
    attempt(card("b"), "correct", 2),
  ];
  const pool = [card("a"), card("c")];
  const profile = history(error, ...round);
  assert.equal(chooseNext(pool, defaultSettings, profile, round)?.id, "x");
  assert.equal(
    chooseNext(pool, defaultSettings, history(...round, error), round)?.id,
    "c",
  );
  assert.equal(
    chooseNext(
      pool,
      defaultSettings,
      { ...profile, hidden: [error.question] },
      round,
    )?.id,
    "c",
  );
  assert.equal(
    chooseNext(pool, defaultSettings, profile, [error, ...round])?.id,
    "c",
  );
});

void test("solo buzzer freezes at buzz, pause extends the deadline, and a set ends cleanly", () => {
  const current = card("one");
  const run: Run = {
    settings: { ...defaultSettings, clock: "buzzer", speed: 120 },
    started: 5000,
    current,
    pool: [current],
    id: "test",
    limit: 1,
    index: 0,
    response: "",
    starter: false,
  };
  const start = clockState(run, 5500);
  assert.equal(start.visible.prompt, "What is");
  assert.ok(start.reading && start.needsBuzz);
  assert.equal(start.deadline, start.readEnd + 5000);
  const paused = { ...run, buzz: 5500, pause: 5800 };
  assert.equal(clockState(paused, 12000).remaining, 9700);
  const next = resume(paused, 15800);
  assert.equal(clockState(next, 16000).remaining, 9500);
  assert.equal(clockState(next, 16000).visible.prompt, start.visible.prompt);
  const bonus = clockState(
    { ...run, current: card("bonus", { bonus: true }) },
    5000,
  );
  assert.equal(bonus.deadline, bonus.readEnd + 20000);
  assert.equal(bonus.needsBuzz, false);
  assert.equal(
    advance(run, history(), [attempt(current, "correct")]).finished,
    true,
  );
});

void test("preserves marked TeX while cleaning up unmarked formulas in imported explanations", () => {
  assert.equal(delimitedMath("$$Fe^{2+}$$ and $x^2$"), "$$Fe^{2+}$$ and $x^2$");
  assert.equal(
    delimitedMath("100\\% or 1 \\times 10^5 \\text{or} 10^5"),
    "100% or $1 \\times 10^5$ or $10^5$",
  );
  assert.equal(
    delimitedMath("Try \\(a + b\\) or \\frac{1}{2}."),
    "Try $a + b$ or $\\frac{1}{2}$.",
  );
  assert.equal(delimitedMath("The price was $50."), "The price was $50.");
});

void test("a source filter matches the whole folder or a specific PDF across page fragments", () => {
  const folder = "https://example.org/Sample-Set-2/";
  const packet = folder + "Round-4B.pdf";
  const first = card("A", { source: packet + "#page=1" });
  const next = card("B", { source: packet + "#page=2", bonus: true });
  const later = card("C", { source: folder + "Round-5.pdf" });
  const elsewhere = card("D", {
    source: "https://example.org/Sample-Set-20/Round-4B.pdf",
  });
  assert.equal(packetName(packet), "Sample set 2 · Round 4B");
  assert.equal(packetOf(next), packet);
  const pool = [next, first, later, elsewhere];
  assert.deepEqual(
    pool.filter((q) => matches(q, { ...defaultSettings, packet: folder })),
    [next, first, later],
  );
  const settings = { ...defaultSettings, packet, mode: "ordered" as const };
  const items = candidates(pool, settings, history()).sort(packetOrder);
  assert.deepEqual(items, [first, next]);
  assert.equal(chooseNext(items, settings, history(), [])?.id, "A");
  assert.equal(
    chooseNext(items, settings, history(), [attempt(first, "incorrect")])?.id,
    "B",
  );
});

void test("specialists learn from the selected format and type only", () => {
  const profile = history(
    ...Array.from({ length: 24 }, (_, i) =>
      attempt(
        card(
          "wrong" + i,
          i % 2 ? { type: "multipleChoice" } : { bonus: false },
        ),
        "incorrect",
        i,
      ),
    ),
  );
  const pool = [
    card("x", { topic: "biology", bonus: true }),
    card("y", { bonus: true }),
  ];
  const filter = {
    ...defaultSettings,
    kind: "bonus" as const,
    format: "shortAnswer" as const,
  };
  assert.equal(chooseNext(pool, filter, profile, [], () => 0.47)?.id, "x");
  assert.equal(
    chooseNext(pool, defaultSettings, profile, [], () => 0.47)?.id,
    "y",
  );
});

void test("spoken drills wait for the real end of speech, freeze on an early buzz and keep time on resume", () => {
  const current = card("voice");
  const run: Run = {
    settings: { ...defaultSettings, clock: "buzzer", readAloud: true },
    started: 5000,
    current,
    pool: [current],
    id: "test",
    limit: 1,
    index: 0,
    response: "",
    starter: false,
  };
  const speech = clockState(run, 35000);
  assert.ok(speech.listening && speech.reading && speech.needsBuzz);
  assert.equal(speech.deadline, Infinity);
  assert.equal(speech.visible.prompt, "");
  const early = clockState({ ...run, buzz: 7000 }, 7500);
  assert.equal(early.reading, false);
  assert.equal(early.visible.prompt, "");
  assert.equal(early.remaining, 9500);
  const done = { ...run, readingDone: 35000 };
  const complete = clockState(done, 36000);
  assert.equal(complete.listening, false);
  assert.equal(complete.visible.prompt, "");
  assert.deepEqual(complete.visible.choices, []);
  assert.equal(complete.remaining, 4000);
  assert.equal(
    clockState(resume({ ...done, pause: 36000 }, 41000), 42000).remaining,
    3000,
  );
  const bonus = clockState(
    { ...done, current: { ...current, bonus: true } },
    36000,
  );
  assert.equal(bonus.needsBuzz, false);
  assert.equal(bonus.remaining, 19000);
});

void test("speech includes topics and choices in order and omits the answer key", () => {
  const q = card("voice", {
    type: "multipleChoice",
    prompt: "How many?",
    choices: [
      { letter: "W", answer: "One" },
      { letter: "X", answer: "Two" },
    ],
  });
  assert.equal(
    readingLines(q).join(" "),
    "Toss-up. Physics. Multiple choice. How many? W, One. X, Two.",
  );
  assert.equal(
    readMath("Find $x^2 + 2 \\times 10^{-5}$"),
    "Find x squared plus 2 times 10 to the power of negative 5",
  );
  assert.equal(readMath("\\frac{1}{2}"), "1 over 2");
});

void test("clearing all recent misses or mastering a topic stops stale recommendations", () => {
  const a = card("past");
  const old = [attempt(a, "incorrect")];
  assert.equal(weakest([...old, attempt(a, "correct", 1)]), undefined);
  const improved = [
    ...old,
    ...Array.from({ length: 10 }, (_, i) =>
      attempt(card("new" + i), "correct", i + 1),
    ),
  ];
  assert.equal(weakest(improved), undefined);
  assert.equal(missed(improved).length, 1);
});

void test("within a subject, adaptive practice can emphasize a weak bonus format even with fewer questions", () => {
  const shortBonus = card("target", { bonus: true });
  const mc = card("strong", { type: "multipleChoice" });
  const attempts = Array.from({ length: 24 }, (_, i) =>
    i % 2 ? attempt(mc, "correct", i) : attempt(shortBonus, "incorrect", i),
  );
  const pool = [
    card("new target", { bonus: true }),
    ...Array.from({ length: 20 }, (_, i) =>
      card("mc " + i, { type: "multipleChoice" }),
    ),
  ];
  const profile = history(...attempts);
  let bonus = 0;
  for (let i = 0; i < 100; i++) {
    const result = chooseNext(
      pool,
      defaultSettings,
      profile,
      [],
      () => i / 100,
    );
    if (result?.bonus) bonus++;
  }
  assert.ok(bonus > 70 && bonus < 100);
  assert.ok(
    !chooseNext(pool, { ...defaultSettings, kind: "tossup" }, profile, [])
      ?.bonus,
  );
});

void test("player score reports break down question types, answer formats and individual penalties", () => {
  const a = attempt(card("a", { type: "multipleChoice" }), "correct");
  const b = attempt(card("b", { bonus: true }), "correct", 1);
  const c = {
    ...attempt(card("c"), "incorrect", 2),
    mode: "multiplayer" as const,
    competition: "individual" as const,
    penalty: true,
  };
  const items = [a, b, c];
  const formats = scoreRows(items, "format", defaultSettings);
  assert.deepEqual(
    formats.map((r) => [r.label, r.score, r.drill.format]),
    [
      ["Multiple choice", 4, "multipleChoice"],
      ["Short answer", 6, "shortAnswer"],
    ],
  );
  const kinds = scoreRows(items, "kind", defaultSettings);
  assert.deepEqual(
    kinds.map((r) => [r.label, r.accuracy, r.score]),
    [
      ["Toss-ups", 50, 0],
      ["Bonuses", 100, 10],
    ],
  );
  assert.equal(summarize([{ ...c, competition: "teams" }]).score, 0);
  assert.equal(summarize(items).score, 10);
});

void test("a post-match drill includes only this player's unresolved misses in that match", () => {
  const wrong = (id: string, player = "alice", session = "match1") => ({
    ...attempt(card(id), "incorrect"),
    id: session + "-" + id + "-0-" + player,
    session,
    mode: "multiplayer" as const,
  });
  const profile = history(
    wrong("one"),
    wrong("two"),
    wrong("three"),
    wrong("four", "beth"),
    wrong("five", "alice", "match2"),
    attempt(card("two"), "correct", 7),
    attempt(card("solo"), "incorrect", 8),
  );
  profile.hidden = [card("three")];
  const params = new URLSearchParams("drill=missed&match=match1&player=alice");
  assert.deepEqual(launch(params, profile).retry, [card("one")]);
  params.set("player", "visitor");
  assert.deepEqual(launch(params, profile).retry, []);
});

function listeningRun(bonus = true): Run {
  const current = card("hidden", {
    type: "multipleChoice",
    bonus,
    answer: "Z",
    choices: ["W", "X", "Y", "Z"].map((letter) => ({
      letter,
      answer: "Secret " + letter,
    })),
  });
  return {
    id: "set",
    current,
    pool: [current],
    index: 0,
    limit: 1,
    starter: false,
    settings: { ...defaultSettings, clock: "timed", reading: "audio" },
    started: 5000,
    response: "",
  };
}

void test("solo presentation works across paces, including legacy saves and instant buzzes", () => {
  const run = listeningRun(false);
  assert.equal(readingMode(defaultSettings), "instant");
  assert.equal(readingMode({ ...defaultSettings, clock: "buzzer" }), "words");
  assert.equal(
    readingMode({ ...defaultSettings, clock: "buzzer", readAloud: true }),
    "audio",
  );
  assert.equal(readingMode({ speed: 0 }), "instant");
  const settings = {
    ...run.settings,
    reading: "instant" as const,
    clock: "buzzer" as const,
  };
  const instant = clockState({ ...run, settings }, 5000);
  assert.equal(instant.visible.prompt, run.current.prompt);
  assert.equal(instant.readEnd, run.started);
  assert.equal(instant.remaining, 5000);
  const words = {
    ...settings,
    reading: "words" as const,
    clock: "untimed" as const,
    speed: 120,
  };
  assert.equal(
    clockState({ ...run, settings: words }, 5500).visible.prompt,
    "What is",
  );
  const timed = clockState(
    { ...run, settings: { ...words, clock: "timed" } },
    6000,
  );
  assert.equal(timed.deadline, timed.readEnd + 15000);
  for (const clock of ["timed", "buzzer", "untimed"] as const) {
    const audio = {
      ...run,
      settings: { ...settings, reading: "audio" as const, clock },
    };
    assert.equal(clockState(audio, 12000).deadline, Infinity);
    const done = finishReading(audio, 12000);
    const timing = clockState(done, 13000);
    assert.equal(
      timing.remaining,
      clock === "timed" ? 14000 : clock === "buzzer" ? 4000 : Infinity,
    );
    assert.equal(timing.visible.prompt, "");
    assert.deepEqual(timing.visible.choices, []);
    assert.equal(timing.canRepeat, false);
    assert.equal(repeatBonus(done, 13000), done);
  }
});

void test("audio-only never includes a prompt or choice text, including after an early buzz", () => {
  const run = listeningRun(false);
  const hidden = audioPrompt(run.current, "Listen", false);
  assert.deepEqual(hidden.choices, []);
  const shown = audioPrompt(run.current, "Type your answer", true);
  assert.deepEqual(
    shown.choices.map((c) => c.letter),
    ["W", "X", "Y", "Z"],
  );
  assert.equal(JSON.stringify(shown).includes("Secret"), false);
  assert.equal(JSON.stringify(shown).includes(run.current.prompt), false);
  assert.equal("answer" in shown, false);
});

void test("solo bonus replay holds answer time, survives a pause and preserves a drafted response", () => {
  const run = listeningRun();
  assert.equal(repeatBonus(run, 7000), run);
  const done = { ...finishReading(run, 10000), response: "W" };
  const replay = repeatBonus(done, 14000);
  assert.equal(replay.repeatStarted, 14000);
  assert.equal(clockState(replay, 43000).remaining, Infinity);
  assert.equal(repeatBonus(replay, 43000), replay);
  const resumed = resume({ ...replay, pause: 16000 }, 20000);
  const complete = finishReading(resumed, 25000);
  assert.equal(complete.response, "W");
  assert.equal(clockState(complete, 25000).remaining, 26000);
  assert.equal(25000 - complete.started, 9000);
  assert.equal(clockState(complete, 27000).canRepeat, true);
  assert.equal(repeatBonus(complete, 51000), complete);
  assert.equal(finishReading(complete, 53000), complete);
  assert.equal(clockState(complete, 51000).remaining, 0);
});

void test("the reader preserves scientific notation, chemical formulas and all four choice labels", () => {
  assert.equal(
    readMath(String.raw`$c=3\times10^8$ m/s`),
    "c equals 3 times 10 to the power of 8 meters per second",
  );
  assert.equal(readMath("0.025 mm"), "0 point 0 2 5 millimeters");
  assert.equal(
    readMath("Find $f(x)=2x^2+5x-12$."),
    "Find f of x equals 2x squared plus 5x minus 12.",
  );
  assert.equal(readMath("ATP and ADP"), "A-T-P and A-D-P");
  assert.equal(readMath("$1s^2 2s^2 2p^4$"), "1 s 2, 2 s 2, 2 p 4");
  assert.equal(readMath("$H_2O$"), "H 2 O");
  const lines = readingLines(listeningRun().current);
  assert.deepEqual(
    lines.slice(2).map((line) => line[0]),
    ["W", "X", "Y", "Z"],
  );
  for (const item of starter) {
    const spoken = readingLines(item);
    assert.equal(spoken.length, 2 + item.choices.length);
    assert.ok(spoken.every((s) => s.length > 1 && !/[\\$^_]/.test(s)));
  }
});

void test("the reader says science terms, charges, phases and symbols without exposing answer notes", async () => {
  assert.equal(
    readMath("Prophase I, metaphase II and photosystem II"),
    "Prophase 1, metaphase 2 and photosystem 2",
  );
  assert.equal(
    readMath("Find the current i in the circuit."),
    "Find the current i in the circuit.",
  );
  assert.equal(readMath("A 4 kg cart"), "A 4 kilogram cart");
  assert.equal(readMath("$SO_4^{2-}$"), "S O 4, 2 minus");
  assert.equal(readMath("$CaCO_3$"), "C A C O 3");
  const message = await spokenLines(
    card("answer", {
      prompt: "Find the value of $x$.",
      answer: "NEVER SAY THIS",
      pronunciations: ["NEVER SAY THIS"],
      explanation: "NEVER SAY THIS",
    }),
  );
  assert.doesNotMatch(message.join(" "), /NEVER SAY THIS/);
});

void test("the local math reader preserves grouping, limits, matrix rows and integration bounds", async () => {
  const lines = await spokenLines(
    card("math", {
      type: "multipleChoice",
      prompt: String.raw`Evaluate $\lim_{x \to 2} \frac{x^2-4}{x-2}$.`,
      choices: [
        { letter: "W", answer: String.raw`$\int_2^7 5 \, dx$` },
        { letter: "X", answer: String.raw`$\log_{3}(9)$` },
        { letter: "Y", answer: String.raw`$\sin 45^{\circ}$` },
        {
          letter: "Z",
          answer: String.raw`$\begin{pmatrix} 2 & 3 \\ 4 & 5 \end{pmatrix}$`,
        },
      ],
    }),
  );
  assert.match(
    lines[1] ?? "",
    /limit as x approaches 2 of the fraction with numerator x squared minus 4 and denominator x minus 2/,
  );
  assert.match(lines[2] ?? "", /integral from 2 to 7 of 5 d x/);
  assert.match(lines[3] ?? "", /log base 3 of 9/);
  assert.match(lines[4] ?? "", /sine (of )?45 degrees/);
  assert.match(lines[5] ?? "", /2 by 2 matrix row 1, 2, 3, row 2, 4, 5/);
  assert.doesNotMatch(lines.join(" "), /[\\$^_]|empty|composed with/);
  const malformed = await spokenLines(
    card("broken", {
      prompt: String.raw`What is $\frac{1}{2$ in decimal form?`,
    }),
  );
  assert.match(malformed[1] ?? "", /in decimal form\?/);
});
