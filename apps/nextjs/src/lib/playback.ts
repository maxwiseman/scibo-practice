import type { PromptData } from "./questions";
import { plainMath } from "./grading";
import { topics } from "./questions";

const units: Record<string, string> = {
  kg: "kilograms",
  km: "kilometers",
  cm: "centimeters",
  mm: "millimeters",
  nm: "nanometers",
  GHz: "gigahertz",
  MHz: "megahertz",
  kHz: "kilohertz",
  Hz: "hertz",
  kW: "kilowatts",
  mL: "milliliters",
  m: "meters",
  s: "seconds",
  J: "joules",
  kJ: "kilojoules",
  W: "watts",
  V: "volts",
};

const numerals = [
  "",
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
];
const functions: Record<string, string> = {
  sin: "sine",
  cos: "cosine",
  tan: "tangent",
  ln: "natural log",
  log: "log",
};

// Prefer a literal reading of common Science Bowl notation. Keep the
// original question unchanged for grading and review.
export function readMath(text: string) {
  return (
    plainMath(text.replace(/\\(?:times|cdot)(?=\d)/g, "*"))
      .replace(
        /\b(prophase|metaphase|anaphase|telophase|meiosis|phase|stage|type|complex|photosystem|factor|class|group|chromosome)\s+([ivx]+)\b/gi,
        (original: string, word: string, numeral: string) => {
          const value = numerals.indexOf(numeral);
          return value > 0 ? word + " " + value : original;
        },
      )
      .replace(
        /\\(?:rightleftharpoons|leftrightarrow)\b|⇌|↔/g,
        " is in equilibrium with ",
      )
      .replace(/\\(?:rightarrow|to)\b|→/g, " yields ")
      .replace(
        /\\overline\{([A-Z]+)\}/g,
        (_, letters: string) => "line segment " + letters.split("").join(" "),
      )
      .replace(
        /\\(alpha|beta|gamma|delta|theta|omega|lambda|mu|sigma|phi|epsilon|rho|tau|eta|psi|nu|kappa)(?![a-z])/gi,
        " $1",
      )
      .replace(
        /\\?(?<!\w)(sin|cos|tan|ln|log)\b/g,
        (_, key: string) => functions[key] ?? key,
      )
      .replace(/sqrt\(([^()]+)\)/g, " square root of $1 ")
      .replace(/\b([fg])\(([a-z])\)/gi, "$1 of $2")
      .replace(/(?<=\d)pi\b/g, " pi")
      // In an electron configuration, 2s^2 is "two s two".
      .replace(
        /\b([1-7])([spdf])\^(\d{1,2})\b(?=\s+[1-7][spdf]\^)/g,
        "$1 $2 $3,",
      )
      .replace(/\b([1-7])([spdf])\^(\d{1,2})\b/g, "$1 $2 $3")
      .replace(/\bm\s*\/\s*s\b/g, "meters per second")
      .replace(
        /(\d)\s*kg\b(?=\s+(?:cart|mass|ball|rock|object|block|box|weight|car|truck|sample)\b)/gi,
        "$1 kilogram",
      )
      .replace(
        /\b(km|m)\s*\/\s*h\b/g,
        (_, key: string) => (units[key] ?? key) + " per hour",
      )
      .replace(
        /(\d)\s*(kg|km|cm|mm|nm|GHz|MHz|kHz|Hz|kW|kJ|mL|m|s|J|W|V)\b(?!\s+\d)/g,
        (_, n: string, key: string) => n + " " + (units[key] ?? key),
      )
      .replace(/°\s*C\b/g, " degrees Celsius ")
      .replace(/°\s*F\b/g, " degrees Fahrenheit ")
      .replace(/Ω/g, " ohms ")
      .replace(/°/g, " degrees ")
      .replace(/\b(?=[A-Za-z\d]*\d)(?:[A-Z][a-z]?\d*)+\b/g, (formula) =>
        (formula.match(/[A-Za-z]|\d+/g) ?? []).join(" ").toUpperCase(),
      )
      .replace(
        /\^\((\d+)([+-])\)/g,
        (_, n: string, sign: string) =>
          ", " + n + (sign === "+" ? " plus " : " minus "),
      )
      .replace(/\^\+([^\d]|$)/g, " plus $1")
      .replace(/\^-([^\d]|$)/g, " minus $1")
      .replace(/_([a-z])/gi, " sub $1")
      .replace(/\^2\b|²/g, " squared ")
      .replace(/\^3\b|³/g, " cubed ")
      .replace(/\^(-?\d+(?:\.\d+)?)/g, " to the power of $1 ")
      .replace(/\^/g, " to the power of ")
      .replace(/\\pm\b|±/g, " plus or minus ")
      .replace(
        /(?<=[\d)]|squared |cubed |\b[a-z]\b )\s*-\s*(?=[\d(]|\b[a-z]\b)/gi,
        " minus ",
      )
      .replace(/(\b[a-z]|\d[a-z])-(?=\d|[a-z]\b)/gi, "$1 minus ")
      .replace(/(^|[\s(=])-(?=\d|[a-z]\b)/gi, "$1negative ")
      .replace(/\*/g, " times ")
      .replace(/\s*\/\s*/g, " over ")
      .replace(/\+/g, " plus ")
      .replace(/<=|≤|\\leq?\b/g, " less than or equal to ")
      .replace(/>=|≥|\\geq?\b/g, " greater than or equal to ")
      .replace(/</g, " less than ")
      .replace(/>/g, " greater than ")
      .replace(/=/g, " equals ")
      .replace(/%/g, " percent ")
      .replace(
        /\b(?:ATP|ADP|AMP|DNA|[mtr]?RNA|NADPH?|NADH?|SI|UV|HIV|MRI|PCR|CPU|LED|AC|DC)\b/g,
        (word) => word.toUpperCase().split("").join("-"),
      )
      .replace(/(?<=\d),(?=\d{3}\b)/g, "")
      .replace(
        /(\d*)\.(\d+)/g,
        (_, whole: string, fraction: string) =>
          (whole || "0") + " point " + fraction.split("").join(" "),
      )
      .replace(/\s+([,?.!])/g, "$1")
      .replace(/\s+/g, " ")
      .trim()
  );
}

// Separate utterances give each letter a distinct pause. This allowlist
// deliberately excludes the answer, explanation and source.
export function readingLines(question: PromptData, read = readMath) {
  const kind = question.bonus ? "Bonus" : "Toss-up";
  const format =
    question.type === "shortAnswer" ? "Short answer" : "Multiple choice";
  return [
    `${kind}. ${topics[question.topic]}. ${format}.`,
    read(question.prompt),
    ...question.choices.map((c) => c.letter + ", " + read(c.answer)),
  ].map((v) => (/[.?!]$/.test(v) ? v : v + "."));
}
