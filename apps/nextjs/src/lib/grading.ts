import type { Question } from "./questions";

// Normalize common typesetting from the answer key. Preserve signs, powers,
// units, word order and whole answers. A substring is never enough.
function grouped(text: string) {
  return /[+=*/]|.-/.test(text) ? "(" + text + ")" : text;
}

export function plainMath(value: string): string {
  return value
    .replace(/\$+/g, "")
    .replace(/\\(?:left|right)\b/g, "")
    .replace(/\\(?:text|mathrm|mathbf|mathit|ce)\s*\{([^{}]*)\}/g, "$1")
    .replace(
      /\\(?:d?frac|tfrac)\{([^{}]+)\}\{([^{}]+)\}/g,
      (_, a: string, b: string) => grouped(a) + "/" + grouped(b),
    )
    .replace(/\\sqrt\{([^{}]+)\}/g, "sqrt($1)")
    .replace(/\\(?:cdot|times)\b|[×·]/g, "*")
    .replace(/\\pi\b|π/g, "pi")
    .replace(/\\(?:,|!|;|:| )/g, " ")
    .replace(/\\%/g, "%")
    .replace(/\\circ\b/g, "°")
    .replace(/\^(\{°\}|°)/g, "°")
    .replace(
      /([_^])\{([^{}]+)\}/g,
      (_, op: string, power: string) => op + grouped(power),
    )
    .replace(/_(\d+)/g, "$1")
    .replace(/[−–—]/g, "-");
}

function normalize(text: string) {
  return plainMath(text.trim())
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (digits) => "^" + digits.normalize("NFKC"))
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/^(?:a|an|the)\s+(?=[a-z]{2})/i, "")
    .replace(/\.$/, "")
    .replace(/(\d),(\d{3})(?=\D|$)/g, "$1$2")
    .replace(/\s*([,+*=^/%°])\s*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function numeric(text: string) {
  text = text.replace(/^10\^([+-]?\d+)$/, "1e$1");
  const match =
    /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?:\/([+-]?\d+)|(?:\*|x)10\^([+-]?\d+))?$/.exec(
      text,
    );
  if (!match) return null;
  const result =
    (Number(match[1]) / Number(match[2] ?? 1)) * 10 ** Number(match[3] ?? 0);
  if (result === 0 && /[1-9]/.test((match[1] ?? "").split("e")[0] ?? ""))
    return null;
  return Number.isFinite(result) ? result : null;
}

export function isCorrect(question: Question, response: string): boolean {
  if (question.type === "multipleChoice") {
    const input = response.trim();
    if (/^[wxyz]$/i.test(input)) return input.toUpperCase() === question.answer;
    const choice = question.choices.find((c) => c.letter === question.answer);
    if (!choice) return false;
    const combined = /^([wxyz])[).:]\s*(.+)$/i.exec(input);
    if (combined && combined[1]?.toUpperCase() !== question.answer)
      return false;
    const exact = (value: string) =>
      plainMath(value).trim().toLowerCase().replace(/\s+/g, " ");
    return exact(combined?.[2] ?? input) === exact(choice.answer);
  }
  const given = normalize(response);
  if (!given || given.length > 400) return false;
  const key = plainMath(question.answer);
  const alternatives: string[] = [];
  const primary = key
    .replace(
      /\s*[([]\s*(?:(?:also )?accept(?:able)?|or)\s*:?\s*([^)\]]+)[)\]]/gi,
      (_, accepted: string) => {
        const allowed = accepted.split(
          /\b(?:do not|don’t|don't|never)\s+accept\b/i,
        )[0];
        if (allowed?.trim()) alternatives.push(allowed.replace(/[;,]\s*$/, ""));
        return "";
      },
    )
    .replace(/\s*[([]\s*do not accept\b.*$/i, "");
  // Keep multi-part keys intact. In a single-answer key, imported ACCEPT
  // parentheticals often give a comma-separated list of synonyms.
  const keys = [primary, ...alternatives];
  if (!/[,;]|\band\b/i.test(primary)) {
    for (const value of alternatives) {
      if (/[a-z]/i.test(value)) keys.push(...value.split(/,\s+/));
    }
  }
  return keys.some((part) =>
    part.split(/\s+or\s+/i).some((choice) => {
      const expected = normalize(choice);
      if (expected === given) return true;
      const number = numeric(expected);
      return number !== null && number === numeric(given);
    }),
  );
}
