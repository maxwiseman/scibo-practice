import { z } from "zod";

import type { Profile } from "./progress";
import { filtersSchema } from "./filters";
import { issueLabels } from "./progress";
import { allTopics, isRound } from "./questions";
import { rules } from "./room/protocol";

const text = z.string().max(50000);
const question = z
  .object({
    id: z.string().min(1).max(64),
    prompt: text.min(1),
    number: z.int(),
    topic: z.enum(allTopics),
    type: z.enum(["multipleChoice", "shortAnswer"]),
    bonus: z.boolean(),
    answer: text.min(1),
    explanation: text,
    source: z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(2048)]),
    pronunciations: z.array(text).max(100),
    choices: z
      .array(
        z.object({ letter: z.enum(["W", "X", "Y", "Z"]), answer: text.min(1) }),
      )
      .max(4),
  })
  .refine((q) =>
    q.type === "shortAnswer"
      ? !q.choices.length
      : q.choices.map((c) => c.letter).join("") === "WXYZ" &&
        q.choices.some((c) => c.letter === q.answer),
  );

const attempt = z.object({
  id: z.string().min(1).max(256),
  session: z.string().min(1).max(128),
  mode: z.enum(["solo", "multiplayer"]),
  competition: z.enum(["teams", "individual"]).optional(),
  outcome: z.enum(["correct", "incorrect", "timeout", "revealed", "skipped"]),
  response: z.string().max(400),
  question,
  at: z.int().nonnegative().max(8640000000000000),
  ms: z.number().finite().nonnegative(),
  adjusted: z.boolean().optional(),
  interrupt: z.boolean().optional(),
  penalty: z.boolean().optional(),
  reading: z.enum(["instant", "words", "audio"]).optional(),
  pace: z.enum(["untimed", "timed", "buzzer"]).optional(),
  buzz: z
    .object({
      ms: z.number().nonnegative().finite(),
      word: z.int().positive().optional(),
      speed: z.int().min(90).max(400).optional(),
    })
    .optional(),
});

const practice = filtersSchema
  .extend({
    mode: z.enum(["adaptive", "shuffle", "ordered", "saved", "missed"]),
    length: z.literal([5, 10, 15, 20, 25, 50]),
    clock: z.enum(["untimed", "timed", "buzzer"]),
    reading: z.enum(["instant", "words", "audio"]).optional(),
    speed: z.int().min(90).max(400),
    readAloud: z.boolean().optional(),
    paired: z.boolean().optional(),
  })
  .refine(
    (s) =>
      (s.mode !== "ordered" || isRound(s.packet)) &&
      (!s.paired ||
        (s.kind === "tossup" && s.mode !== "saved" && s.mode !== "missed")),
  );

const stamp = {
  id: z.string().min(1).max(64),
  at: z.int().nonnegative().max(8640000000000000),
};
const named = { ...stamp, name: z.string().trim().min(1).max(60) };
const preset = z.discriminatedUnion("type", [
  z.object({ ...named, type: z.literal("practice"), settings: practice }),
  z.object({ ...named, type: z.literal("room"), settings: rules }),
]);
const report = z
  .object({
    ...stamp,
    question,
    issue: z.enum(Object.keys(issueLabels) as (keyof typeof issueLabels)[]),
    note: z.string().max(400),
  })
  .refine((r) => r.id === r.question.id);

const backup = z.object({
  app: z.literal("scibo-practice"),
  version: z.literal(1),
  attempts: z.array(attempt).max(100000),
  saved: z.array(question).max(30000),
  hidden: z.array(question).max(30000),
  presets: z.array(preset).max(1000).optional(),
  reports: z.array(report).max(30000).optional(),
});

export function serializeProfile({
  attempts,
  saved,
  hidden,
  presets,
  reports,
}: Profile) {
  return JSON.stringify({
    app: "scibo-practice",
    version: 1,
    attempts,
    saved,
    hidden,
    presets,
    reports,
  });
}

export function parseProfile(data: string): Profile {
  const {
    app: _app,
    version: _version,
    ...profile
  } = backup.parse(JSON.parse(data));
  return profile;
}

// Keep existing corrections. Importing the same backup twice adds nothing.
export function additions(local: Profile, incoming: Profile): Profile {
  function distinct<T extends { id: string }>(current: T[], candidates: T[]) {
    const existing = new Set(current.map((item) => item.id));
    return candidates.filter((item) => {
      if (existing.has(item.id)) return false;
      existing.add(item.id);
      return true;
    });
  }
  return {
    attempts: distinct(local.attempts, incoming.attempts),
    saved: distinct(local.saved, incoming.saved),
    hidden: distinct(local.hidden, incoming.hidden),
    ...(incoming.presets && {
      presets: distinct(local.presets ?? [], incoming.presets),
    }),
    ...(incoming.reports && {
      reports: distinct(local.reports ?? [], incoming.reports),
    }),
  };
}
