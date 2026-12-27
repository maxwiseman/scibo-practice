import type { Attempt, Outcome, Profile } from "../src/lib/progress";
import type { Question } from "../src/lib/questions";

export function card(id: string, details: Partial<Question> = {}): Question {
  return {
    id,
    topic: "physics",
    type: "shortAnswer",
    prompt: "What is the answer to question " + id + "?",
    number: 1,
    bonus: false,
    choices: [],
    answer: "0.25",
    pronunciations: [],
    explanation: "A test explanation",
    source: "",
    ...details,
  };
}

export function attempt(
  question: Question,
  outcome: Outcome,
  index = 0,
): Attempt {
  return {
    question,
    outcome,
    mode: "solo",
    response: outcome === "correct" ? question.answer : "",
    id: "attempt-" + index,
    session: "solo",
    at: 1000 * (index + 1),
    ms: 2400,
  };
}

export function history(...attempts: Attempt[]): Profile {
  return { attempts, saved: [], hidden: [] };
}
