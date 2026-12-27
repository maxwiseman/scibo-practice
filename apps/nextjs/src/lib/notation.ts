// Some PDF imports contain TeX outside math delimiters, especially in keys.
// Only mark recognizable fragments, keeping the original record for export.
const marked = /(\$\$[\s\S]+?\$\$|\$[^$\n]+\$|\\\(.+?\\\)|\\\[[\s\S]+?\\\])/g;
const bare =
  /(?:\b\d+(?:\.\d+)?\s*\\(?:times|cdot)\s*)?\b10\^(?:\{[-+]?\d+\}|[-+]?\d+)|\\(?:d?frac|tfrac)\{[^{}]+\}\{[^{}]+\}|\\sqrt\{[^{}]+\}|\\(?:pi|theta|alpha|beta|gamma|Delta|omega|lambda|mu|pm|times|cdot)\b|\b[a-zA-Z0-9]+(?:[_^](?:\{[^{}]+\}|[+-]?\d+))+/g;

export function delimitedMath(text: string) {
  return text
    .split(marked)
    .map((part, i) => {
      if (i % 2)
        return part.startsWith("\\") ? "$" + part.slice(2, -2) + "$" : part;
      return part
        .replace(/\\%/g, "%")
        .replace(/\\text\{([^{}]*)\}/g, "$1")
        .replace(bare, (math) => "$" + math + "$");
    })
    .join("");
}
