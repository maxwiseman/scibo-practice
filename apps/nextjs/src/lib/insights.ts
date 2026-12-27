import type { Attempt } from "./progress";
import type { Topic } from "./questions";
import { recentQuestions, summarize } from "./progress";

interface Comparison {
  spoken: Attempt[];
  written: Attempt[];
}

// Use one rolling window per topic so a long-abandoned drill can't keep
// generating advice. Balance each format, question type and pace separately:
// a timed multiple-choice bonus shouldn't be compared to an untimed toss-up.
export function listeningGaps(attempts: Attempt[]) {
  const topics = new Map<Topic, Map<string, Comparison>>();
  for (const a of recentQuestions(attempts, 40, true)) {
    const q = a.question;
    const key = [q.type, q.bonus, a.mode, a.competition, a.pace].join(":");
    const groups = topics.get(q.topic) ?? new Map<string, Comparison>();
    const sample = groups.get(key) ?? { spoken: [], written: [] };
    (a.reading === "audio" ? sample.spoken : sample.written).push(a);
    groups.set(key, sample);
    topics.set(q.topic, groups);
  }
  const results = [];
  for (const [topic, groups] of topics) {
    const audio: Attempt[] = [],
      text: Attempt[] = [];
    for (const { spoken, written } of groups.values()) {
      const count = Math.min(spoken.length, written.length);
      if (!count) continue;
      audio.push(...spoken.slice(-count));
      text.push(...written.slice(-count));
    }
    const count = audio.length;
    if (count < 5) continue;
    const spoken = summarize(audio);
    const written = summarize(text);
    // At least a 20-point gap and two extra misses. A single timeout in
    // a short set should not be enough to suggest a listening problem.
    const delta = written.correct - spoken.correct;
    if (delta < 2 || delta * 5 < count) continue;
    const listening = spoken.accuracy ?? 0;
    const reading = written.accuracy ?? 0;
    results.push({
      topic,
      reading,
      listening,
      gap: reading - listening,
      count,
    });
  }
  return results.sort((a, b) => b.gap - a.gap || b.count - a.count);
}
