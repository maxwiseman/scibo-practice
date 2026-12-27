import type { question } from "@scibo/db/schema";

type Row = typeof question.$inferSelect;
export type Topic = Row["topic"];
export const topics = {
  biology: "Biology",
  chemistry: "Chemistry",
  "earth and space": "Earth and space",
  energy: "Energy",
  math: "Math",
  physics: "Physics",
  astronomy: "Astronomy",
  "earth science": "Earth science",
  "general science": "General science",
} satisfies Record<Topic, string>;
export const allTopics = Object.keys(topics) as Topic[];

export interface PromptData {
  topic: Topic;
  type: Row["type"];
  bonus: boolean;
  prompt: string;
  choices: { letter: string; answer: string }[];
}

export interface Question extends PromptData {
  id: string;
  /** A letter for multiple choice, otherwise the complete answer key. */
  answer: string;
  explanation: string;
  source: string;
  number: number;
  pronunciations: string[];
}

export interface Pair {
  tossup: Question;
  bonus?: Question;
}

export type Format = Question["type"] | "both";
export type Kind = "both" | "tossup" | "bonus";
export interface Filters {
  topics: Topic[];
  format: Format;
  kind: Kind;
  /** A source folder (trailing slash) or one PDF without the page fragment. */
  packet?: string;
}

export function packetOf(item: Question) {
  if (item.id.startsWith("starter-")) {
    // Each starter round includes two pairs from each subject.
    const round = item.number % 2 ? 1 : 2;
    return "starter/" + round;
  }
  return item.source.split("#")[0] ?? "";
}

export const isRound = (packet?: string) => !!packet && !packet.endsWith("/");
export const folderOf = (packet: string) =>
  packet.slice(0, packet.lastIndexOf("/") + 1);

export function packetName(packet: string) {
  const folder = folderOf(packet);
  const set =
    folder === "starter/"
      ? "Starter set"
      : (folder.split("/").at(-2) ?? "")
          .replace(/^sample[-_]set[-_]/i, "Sample set ")
          .replaceAll(/[-_]+/g, " ");
  if (!isRound(packet)) return set;
  const name = packet.slice(folder.length).replace(/\.pdf$/i, "");
  const round =
    folder === "starter/" ? "Round " + name : name.replaceAll(/[-_]+/g, " ");
  return set + " · " + round;
}

export function packetOrder(a: Question, b: Question) {
  return a.number - b.number || Number(a.bonus) - Number(b.bonus);
}

export function matches(item: Question, filters: Filters) {
  const packet = filters.packet;
  if (
    packet &&
    !(packet.endsWith("/")
      ? packetOf(item).startsWith(packet)
      : packetOf(item) === packet)
  )
    return false;
  return (
    filters.topics.includes(item.topic) &&
    (filters.format === "both" || item.type === filters.format) &&
    (filters.kind === "both" || item.bonus === (filters.kind === "bonus"))
  );
}

export function points(item: Pick<PromptData, "bonus">) {
  return item.bonus ? 10 : 4;
}

export function answerText(item: Question) {
  const choice = item.choices.find((c) => c.letter === item.answer);
  return choice ? `${choice.letter}) ${choice.answer}` : item.answer;
}

export function promptKey(item: PromptData) {
  return item.prompt.toLowerCase().replace(/\s+/g, " ").trim();
}

// Keep LaTeX and words intact during progressive reading.
export function words(text: string) {
  return (
    text.match(
      /\$\$[\s\S]+?\$\$\S*|\$[^$]+\$\S*|\\\([\s\S]+?\\\)\S*|\\\[[\s\S]+?\\\]\S*|\S+/g,
    ) ?? []
  );
}

export function readingLength(item: PromptData) {
  return (
    words(item.prompt).length +
    item.choices.reduce((n, c) => n + 1 + words(c.answer).length, 0)
  );
}

export function readThrough(item: PromptData, count: number): PromptData {
  const tokens = words(item.prompt);
  let left = count - tokens.length;
  const choices: PromptData["choices"] = [];
  for (const choice of item.choices) {
    if (left <= 0) break;
    const content = words(choice.answer);
    choices.push({
      letter: choice.letter,
      answer: content.slice(0, left - 1).join(" "),
    });
    left -= 1 + content.length;
  }
  // Explicit allowlist. This is also the player view of a live question.
  return {
    topic: item.topic,
    type: item.type,
    bonus: item.bonus,
    prompt: tokens.slice(0, Math.max(0, count)).join(" "),
    choices,
  };
}
