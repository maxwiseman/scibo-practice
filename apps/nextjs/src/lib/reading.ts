import type { PromptData } from "./questions";
import { readingLength, words } from "./questions";

export interface BuzzPoint {
  /** Time into the reading, excluding pauses and time spent typing. */
  ms: number;
  /** One-based last visible word, counting each W/X/Y/Z label. */
  word?: number;
  /** Present for an audio interruption, so we can play the exact prefix. */
  speed?: number;
}

export function buzzPoint(
  q: PromptData,
  settings: ReadingSettings,
  ms: number,
  early: boolean,
): BuzzPoint {
  const point = { ms: Math.max(0, Math.round(ms)) };
  if (!early) return point;
  const speed = readingSpeed(settings);
  const mode = readingMode(settings);
  if (mode === "audio") return { ...point, speed };
  if (mode === "words")
    return {
      ...point,
      word: Math.min(readingLength(q), Math.floor((ms * speed) / 60000) + 1),
    };
  return point;
}

// Both the reveal and the review keep math expressions intact. A choice
// starts with its spoken letter, which takes a word of its own.
export function buzzToken(q: PromptData, word: number) {
  let left = word - 1;
  const stem = words(q.prompt);
  if (left < stem.length) return stem[left];
  left -= stem.length;
  for (const c of q.choices) {
    if (left === 0) return c.letter;
    const tokens = words(c.answer);
    if (left <= tokens.length) return tokens[left - 1];
    left -= tokens.length + 1;
  }
}

export type ReadingMode = "instant" | "words" | "audio";

export interface ReadingSettings {
  reading?: ReadingMode;
  speed: number;
}

// Older rooms encoded instant reading as zero wpm. Solo sets previously
// chose the presentation through the buzzer and read-aloud controls.
export function readingMode(
  settings: ReadingSettings & {
    clock?: string;
    readAloud?: boolean;
  },
): ReadingMode {
  if (settings.reading) return settings.reading;
  if (settings.clock === "buzzer" && settings.readAloud) return "audio";
  if (settings.clock && settings.clock !== "buzzer") return "instant";
  return settings.speed ? "words" : "instant";
}

export function readingSpeed(settings: ReadingSettings) {
  return settings.speed || 180;
}

// Narration adjusts rhythm without changing pitch. Its base speed
// is close to the usual 180 wpm text setting, with pauses between choices.
export function voiceRate(wpm: number) {
  return Math.min(
    1.5,
    Math.max(0.75, Math.round((1 + (wpm - 180) / 240) * 20) / 20),
  );
}

// Never pass the written question or any option text to the player UI
// during an audio turn, even after the voice stops or the player buzzes.
export function audioPrompt(
  { topic, type, bonus }: PromptData,
  status: string,
  answering: boolean,
): PromptData {
  return {
    topic,
    type,
    bonus,
    prompt: status,
    choices:
      answering && type === "multipleChoice"
        ? ["W", "X", "Y", "Z"].map((letter) => ({ letter, answer: "" }))
        : [],
  };
}
