import katex from "katex";

import type { PromptData } from "../lib/questions";
import { readingLines, readMath } from "../lib/playback";

// Use structural MathML for expressions where a literal left-to-right
// reading would lose information. Keep chemistry, units and short inline
// values with the science-specific reader.
const structured =
  /\\(?:[dt]?frac|sqrt|int|lim|sum|begin|left|log|ln|(?:arc)?(?:sin|cos|tan|sec|csc|cot)|star|neq|cap|mathcal|mod|mathbf|approx|geq|leq|infty|Delta|epsilon|mu)(?![a-zA-Z])|\|.+\||\^\{?[a-z]|[A-Z]_\{\d+\/|[a-z]'\(|[fgh]\([a-z]\)\s*=/;
const expression = /\${1,2}([^$]+)\${1,2}|\\\((.+?)\\\)/g;

async function loadEngine() {
  // The bundled CJS API exposes named exports in Next and a default
  // namespace in native Node imports.
  const api = await import("speech-rule-engine");
  const engine = api.default ?? api;
  await engine.setupEngine({
    locale: "en",
    domain: "clearspeak",
    style: "default",
  });
  await engine.engineReady();
  return engine.toSpeech;
}
let ready: ReturnType<typeof loadEngine> | undefined;

function equation(tex: string, speak: (xml: string) => string) {
  const source = tex
    .replace(/\^\{?\\circ\}?|\\degree\b/g, "\\text{ degrees}")
    .replace(/(?<!\\)\\[,!;:]/g, " ");
  const markup = katex.renderToString(source, {
    output: "mathml",
    displayMode: true,
    trust: false,
    maxSize: 12,
    maxExpand: 300,
    strict: "ignore",
  });
  const xml = /<math[\s\S]*?<\/math>/.exec(markup)?.[0];
  if (!xml) return "";
  return speak(xml)
    .replace(/\blim over (.+?) right arrow /g, "the limit as $1 approaches ")
    .replace(/\bnormal triangle\b/g, "delta")
    .replace(/\bnormal infinity\b/g, "infinity")
    .replace(/\bl n of\b/g, "natural log of")
    .replace(/\bto the ([a-z])-th power\b/g, "to the power of $1")
    .replace(/\bopen paren ([a-z]|\d+(?: degrees)?) close paren\b/gi, "$1")
    .replace(/\b(open|close) paren\b/g, "$1 parenthesis")
    .replace(/\bempty\b/g, "")
    .replace(
      /\bRow (\d+): ([^R]+)/g,
      (_, row: string, cells: string) =>
        "row " + row + ", " + cells.trim().split(/\s+/).join(", ") + ", ",
    )
    .trim()
    .replace(/,$/, "");
}

export async function spokenLines(question: PromptData) {
  const inputs = [question.prompt, ...question.choices.map((c) => c.answer)];
  if (!inputs.some((s) => structured.test(s))) return readingLines(question);
  const speak = await (ready ??= loadEngine());
  return readingLines(question, (text) =>
    readMath(
      text.replace(
        expression,
        (
          original: string,
          math: string | undefined,
          inline: string | undefined,
        ) => {
          const value = math ?? inline ?? "";
          if (!structured.test(value)) return original;
          try {
            const spoken = equation(value, speak);
            if (spoken) return " " + spoken + " ";
          } catch {
            // A malformed expression in the imported bank can still be read
            // literally, without discarding the rest of the question.
          }
          return original;
        },
      ),
    ),
  );
}
