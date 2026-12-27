import type { ReactNode } from "react";
import { memo } from "react";
import katex from "katex";

import type { PromptData } from "~/lib/questions";
import { delimitedMath } from "~/lib/notation";
import { topics, words } from "~/lib/questions";

export const MathText = memo(function MathText({ text }: { text: string }) {
  return (
    <span className="math-text">
      {delimitedMath(text)
        .split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+\$)/g)
        .map((part, index) => {
          if (index % 2 === 0) return part;
          const formula = part.replace(/^\${1,2}|\${1,2}$/g, "");
          try {
            const html = katex.renderToString(formula, {
              trust: false,
              maxSize: 12,
              maxExpand: 300,
              strict: "ignore",
            });
            return (
              <span
                className="inline-block max-w-full overflow-x-auto align-middle"
                key={index}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            );
          } catch {
            return formula;
          }
        })}
    </span>
  );
});

export function ReviewText({ text, word }: { text: string; word?: number }) {
  if (!word || word < 1) return <MathText text={text} />;
  const tokens = words(text);
  const token = tokens[word - 1];
  if (!token) return <MathText text={text} />;
  return (
    <>
      {word > 1 && (
        <>
          <MathText text={tokens.slice(0, word - 1).join(" ")} />{" "}
        </>
      )}
      <mark
        className="bg-primary/15 rounded-sm text-inherit underline decoration-2 underline-offset-4"
        data-buzz-word=""
        title="Buzzed here"
      >
        <MathText text={token} />
      </mark>
      {word < tokens.length && (
        <>
          {" "}
          <MathText text={tokens.slice(word).join(" ")} />
        </>
      )}
    </>
  );
}

export function Prompt({
  question,
  tools,
  buzzWord,
}: {
  question: PromptData;
  tools?: ReactNode;
  buzzWord?: number;
}) {
  return (
    <div className="w-full">
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="text-muted-foreground text-sm leading-snug text-pretty max-[400px]:text-[13px] sm:text-lg">
          {question.bonus ? "Bonus" : "Toss Up"}
          <span className="mx-2">·</span>
          <span className="inline-block">{topics[question.topic]}</span>
        </div>
        {tools && <div className="-mr-1.5 flex shrink-0">{tools}</div>}
      </div>
      <h1 className="w-full text-[1.5rem] leading-[1.3] sm:text-3xl sm:leading-tight">
        {question.prompt ? (
          <ReviewText text={question.prompt} word={buzzWord} />
        ) : (
          <span className="text-muted-foreground">Get ready…</span>
        )}
      </h1>
    </div>
  );
}
