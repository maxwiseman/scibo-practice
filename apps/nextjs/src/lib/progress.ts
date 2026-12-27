import type { Filters, Question, Topic } from "./questions";
import type { BuzzPoint, ReadingMode, ReadingSettings } from "./reading";
import type { Rules } from "./room/types";
import { allTopics, matches, points, promptKey, topics } from "./questions";

export type Outcome =
  | "correct"
  | "incorrect"
  | "timeout"
  | "skipped"
  | "revealed";
export interface Attempt {
  id: string;
  session: string;
  mode: "solo" | "multiplayer";
  question: Question;
  response: string;
  outcome: Outcome;
  at: number;
  ms: number;
  competition?: "teams" | "individual";
  penalty?: boolean;
  adjusted?: boolean;
  interrupt?: boolean;
  /** Absent for older attempts and human readers. */
  reading?: ReadingMode;
  pace?: Settings["clock"];
  /** Position in the original reading, independent of answer time. */
  buzz?: BuzzPoint;
}

export type Preset = { id: string; name: string; at: number } & (
  | { type: "practice"; settings: Settings }
  | { type: "room"; settings: Rules }
);

export const issueLabels = {
  answer: "Wrong answer",
  extraction: "Missing or garbled text",
  math: "Broken formula",
  audio: "Mispronunciation",
  other: "Other",
};

export interface QuestionReport {
  /** One editable report per question. */
  id: string;
  at: number;
  question: Question;
  issue: keyof typeof issueLabels;
  note: string;
}

export interface Profile {
  attempts: Attempt[];
  saved: Question[];
  hidden: Question[];
  presets?: Preset[];
  reports?: QuestionReport[];
}

export type PracticeMode =
  | "adaptive"
  | "shuffle"
  | "ordered"
  | "missed"
  | "saved";
export interface Settings extends Filters, ReadingSettings {
  mode: PracticeMode;
  length: number;
  /** Counts toss-ups only. Each win unlocks its original bonus. */
  paired?: boolean;
  clock: "untimed" | "timed" | "buzzer";
  /** Legacy preference for saved buzzer sets. */
  readAloud?: boolean;
}

export const defaultSettings: Settings = {
  mode: "adaptive",
  length: 10,
  clock: "untimed",
  speed: 180,
  format: "both",
  kind: "both",
  topics: allTopics,
};

export const modeLabels = {
  adaptive: "Adaptive",
  shuffle: "Random",
  ordered: "In order",
  missed: "Missed",
  saved: "Bookmarks",
};

export const outcomeLabels = {
  correct: "Correct",
  incorrect: "Incorrect",
  timeout: "Time’s up",
  skipped: "Skipped",
  revealed: "Answer revealed",
};

export function isAttempt(item: Attempt) {
  return item.outcome !== "skipped";
}

export function earned(attempt: Attempt) {
  if (attempt.outcome === "correct") return points(attempt.question);
  return attempt.competition === "individual" && attempt.penalty ? -4 : 0;
}

export function summarize(attempts: Attempt[]) {
  let score = 0,
    correct = 0,
    total = 0,
    streak = 0,
    best = 0,
    time = 0,
    possible = 0;
  for (const attempt of attempts) {
    if (!isAttempt(attempt)) continue;
    total++;
    time += attempt.ms;
    possible += points(attempt.question);
    score += earned(attempt);
    if (attempt.outcome === "correct") {
      correct++;
      best = Math.max(best, ++streak);
    } else {
      streak = 0;
    }
  }
  return {
    score,
    possible,
    correct,
    total,
    skipped: attempts.length - total,
    streak,
    best,
    accuracy: total ? Math.round((100 * correct) / total) : null,
    seconds: total ? Math.round(time / total / 100) / 10 : 0,
  };
}

// A few guesses shouldn't permanently define a weak subject. Start with a
// neutral prior, discount older evidence, and retain some exploration weight.
function performanceFor(history: Attempt[]) {
  let total = 0,
    wrong = 0;
  for (const item of history.slice(-40)) {
    total = total * 0.9 + 1;
    wrong = wrong * 0.9 + Number(item.outcome !== "correct");
  }
  const weakness = (wrong + 1) / (total + 2);
  const recent = summarize(history.slice(-10)).accuracy;
  const previous = summarize(history.slice(-20, -10)).accuracy;
  return {
    ...summarize(history),
    weakness,
    recent,
    trend:
      history.length >= 20 && recent !== null && previous !== null
        ? recent - previous
        : null,
  };
}

export function byTopic(attempts: Attempt[]) {
  const groups = new Map<Topic, Attempt[]>();
  for (const item of attempts) {
    if (!isAttempt(item)) continue;
    const key = item.question.topic;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return allTopics.map((topic) => ({
    topic,
    ...performanceFor(groups.get(topic) ?? []),
  }));
}

export function weakest(attempts: Attempt[], minAttempts = 1) {
  const pending = new Set(missed(attempts).map((a) => a.question.topic));
  return byTopic(attempts)
    .filter(
      (row) =>
        row.total >= minAttempts &&
        row.recent !== 100 &&
        pending.has(row.topic),
    )
    .sort((a, b) => b.weakness - a.weakness)[0];
}

// Keep every attempt in the scoreboard, but don't let a single troublesome
// prompt (including copies from another packet) fill a recommendation sample.
// History is chronological. The most recent attempt supersedes older retries.
export function recentQuestions(
  attempts: Attempt[],
  limit: number,
  byReading = false,
) {
  const seen = new Map<Topic, Set<string>>();
  const latest: Attempt[] = [];
  for (let i = attempts.length - 1; i >= 0; i--) {
    const a = attempts[i];
    if (
      !a ||
      !isAttempt(a) ||
      a.outcome === "revealed" ||
      (byReading && !a.reading)
    )
      continue;
    const { topic } = a.question;
    const prompts = seen.get(topic) ?? new Set<string>();
    if (prompts.size >= limit) continue;
    const mode = byReading && a.reading === "audio" ? "audio:" : "text:";
    const key = mode + promptKey(a.question);
    if (prompts.has(key)) continue;
    prompts.add(key);
    seen.set(topic, prompts);
    latest.push(a);
  }
  return latest.reverse();
}

// One timeout is a reason to retry the question. A topic recommendation
// needs at least two misses across the last five to ten distinct questions.
export function focusTopic(attempts: Attempt[]) {
  return byTopic(recentQuestions(attempts, 10))
    .filter((row) => row.total >= 5 && row.total - row.correct >= 2)
    .sort((a, b) => b.weakness - a.weakness)[0];
}

export type Grouping = "topic" | "format" | "kind" | "reading";
export function scoreRows(
  attempts: Attempt[],
  group: Grouping,
  filters: Filters,
) {
  if (group === "reading") {
    return (["instant", "words", "audio"] as const).map((reading) => ({
      label: { instant: "Instant", words: "Word by word", audio: "Audio only" }[
        reading
      ],
      drill: filters,
      reading,
      ...performanceFor(
        attempts.filter(
          (a) =>
            a.reading === reading &&
            isAttempt(a) &&
            matches(a.question, filters),
        ),
      ),
    }));
  }
  if (group === "topic")
    return byTopic(attempts.filter((a) => matches(a.question, filters)))
      .filter((row) => filters.topics.includes(row.topic))
      .map((row) => ({
        ...row,
        label: topics[row.topic],
        reading: undefined,
        drill: { ...filters, topics: [row.topic] },
      }));
  const groups: { label: string; drill: Filters }[] =
    group === "format"
      ? [
          {
            label: "Multiple choice",
            drill: { ...filters, format: "multipleChoice" },
          },
          {
            label: "Short answer",
            drill: { ...filters, format: "shortAnswer" },
          },
        ]
      : [
          { label: "Toss-ups", drill: { ...filters, kind: "tossup" } },
          { label: "Bonuses", drill: { ...filters, kind: "bonus" } },
        ];
  return groups
    .filter(
      (row) => filters[group] === "both" || row.drill[group] === filters[group],
    )
    .map((row) => ({
      ...row,
      reading: undefined,
      ...performanceFor(
        attempts.filter((a) => isAttempt(a) && matches(a.question, row.drill)),
      ),
    }));
}

export function missed(attempts: Attempt[]) {
  const outstanding = new Map<string, Attempt>();
  for (const attempt of attempts) {
    if (!isAttempt(attempt)) continue;
    const key = promptKey(attempt.question);
    if (attempt.outcome === "correct") outstanding.delete(key);
    else outstanding.set(key, attempt);
  }
  return [...outstanding.values()].sort((a, b) => a.at - b.at);
}

export function visibleQuestions(items: Question[], hidden: Question[]) {
  const excluded = new Set(hidden.map(promptKey));
  return items.filter((q) => !excluded.has(promptKey(q)));
}

export function relevantHistory(profile: Profile, filters: Filters) {
  const excluded = new Set(profile.hidden.map(promptKey));
  return profile.attempts.filter(
    (a) => matches(a.question, filters) && !excluded.has(promptKey(a.question)),
  );
}

export function matchMisses(profile: Profile, match: string, player: string) {
  return missed(relevantHistory(profile, defaultSettings))
    .filter(
      (a) =>
        a.mode === "multiplayer" &&
        a.session === match &&
        a.id.endsWith("-" + player),
    )
    .map((a) => a.question);
}

export function candidates(
  pool: Question[],
  settings: Settings,
  profile: Profile,
) {
  const result = new Map<string, Question>();
  const items =
    settings.mode === "saved"
      ? profile.saved
      : settings.mode === "missed"
        ? missed(relevantHistory(profile, settings)).map((a) => a.question)
        : pool;
  for (const item of visibleQuestions(items, profile.hidden)) {
    if (matches(item, settings)) result.set(promptKey(item), item);
  }
  return [...result.values()];
}

/**
 * Re-evaluate after every answer. Interleave a due miss every few questions
 * and otherwise draw a topic by need, then a fresh prompt within that topic.
 * Topic weight is independent of the size of that topic's question bank.
 */
export function chooseNext(
  pool: Question[],
  settings: Settings,
  profile: Profile,
  round: Attempt[],
  random = Math.random,
) {
  const used = new Set(round.map((a) => promptKey(a.question)));
  const available = visibleQuestions(pool, profile.hidden).filter(
    (q) => matches(q, settings) && !used.has(promptKey(q)),
  );
  if (settings.mode === "ordered") return available[0];
  if (settings.mode !== "adaptive")
    return available[Math.floor(random() * available.length)];

  const relevant = relevantHistory(profile, settings);
  const lastSeen = new Map<string, number>();
  profile.attempts.forEach((a, i) => lastSeen.set(promptKey(a.question), i));
  if (round.length % 4 === 2 || !available.length) {
    const pairs = settings.paired
      ? new Map(available.map((q) => [q.id, q]))
      : undefined;
    const due = missed(relevant).find(
      (a) =>
        !used.has(promptKey(a.question)) &&
        (!pairs || pairs.has(a.question.id)) &&
        profile.attempts.length -
          1 -
          (lastSeen.get(promptKey(a.question)) ?? 0) >=
          2,
    );
    if (due) return pairs?.get(due.question.id) ?? due.question;
  }

  const fresh = available.filter((q) => !lastSeen.has(promptKey(q)));
  const items = fresh.length ? fresh : available;
  const present = new Set(items.map((q) => q.topic));
  // A repeated miss still comes back for review, but does not enter the
  // topic or format lottery once for every retry of the same question.
  const evidence = recentQuestions(relevant, 40);
  const weights = byTopic(evidence)
    .filter((r) => present.has(r.topic))
    .map((row) => {
      const repeated = round.at(-1)?.question.topic === row.topic;
      return {
        topic: row.topic,
        weight: (0.1 + row.weakness ** 2) * (repeated ? 0.4 : 1),
      };
    });
  let draw = random() * weights.reduce((sum, w) => sum + w.weight, 0);
  const topic = weights.find((w) => (draw -= w.weight) < 0)?.topic;
  const options = items.filter((q) => q.topic === topic);
  // On a short packet prefer the least recently answered once all are familiar.
  if (!fresh.length) {
    return options.sort(
      (a, b) =>
        (lastSeen.get(promptKey(a)) ?? 0) - (lastSeen.get(promptKey(b)) ?? 0),
    )[0];
  }
  // Within a topic, learn from toss-ups and bonuses separately, including
  // short-answer versus multiple-choice performance. A large pile of one
  // format should not crowd out another specialty.
  const variants = new Map<string, Question[]>();
  const variant = (q: Question) => q.type + "-" + Number(q.bonus);
  for (const item of options) {
    const group = variants.get(variant(item)) ?? [];
    group.push(item);
    variants.set(variant(item), group);
  }
  const groups = [...variants].map(([key, questions]) => {
    const history = evidence.filter(
      (a) => a.question.topic === topic && variant(a.question) === key,
    );
    const { weakness } = performanceFor(history);
    return { questions, weight: 0.1 + weakness ** 2 };
  });
  let pick = random() * groups.reduce((sum, g) => sum + g.weight, 0);
  const selected =
    groups.find((g) => (pick -= g.weight) < 0)?.questions ?? options;
  return selected[Math.floor(random() * selected.length)];
}

export function formatPercent(accuracy: number | null) {
  return accuracy === null ? "—" : `${accuracy}%`;
}
