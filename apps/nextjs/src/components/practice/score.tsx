import { useState } from "react";
import { Check, ChevronDown, Minus, X } from "lucide-react";

import { cn } from "@scibo/ui";
import { Button } from "@scibo/ui/button";

import type { Attempt } from "~/lib/progress";
import {
  byTopic,
  earned,
  formatPercent,
  outcomeLabels,
  summarize,
} from "~/lib/progress";
import { topics } from "~/lib/questions";
import { MathText } from "../prompt";
import { BookmarkButton, BuzzReview, Solution } from "../question";

export function Totals({ attempts }: { attempts: Attempt[] }) {
  const summary = summarize(attempts);
  const stats = [
    ["Accuracy", formatPercent(summary.accuracy)],
    ["Correct", `${summary.correct} / ${summary.total}`],
    ["Points", String(summary.score)],
    ["Best streak", String(summary.best)],
  ];
  return (
    <dl className="grid grid-cols-[1fr_minmax(max-content,1fr)_1fr] gap-3 sm:grid-cols-[1fr_minmax(max-content,1fr)_1fr_1fr] sm:gap-5">
      {stats.map(([label, value]) => (
        <div
          key={label}
          className={label === "Best streak" ? "hidden sm:block" : undefined}
        >
          <dt className="quiet">{label}</dt>
          <dd
            className={cn(
              "mt-1 text-xl font-medium tracking-tight tabular-nums sm:text-3xl",
              summary.total > 999 && "max-sm:text-base sm:max-lg:text-2xl",
            )}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function AttemptRow({ item }: { item: Attempt }) {
  const { question, outcome, response } = item;
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className="group border-b"
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 py-4 [&::-webkit-details-marker]:hidden">
        {outcome === "correct" ? (
          <Check size={18} className="positive shrink-0" />
        ) : outcome === "skipped" ? (
          <Minus size={18} className="text-muted-foreground shrink-0" />
        ) : (
          <X size={18} className="negative shrink-0" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="text-muted-foreground text-xs">
            {topics[question.topic]} · {question.bonus ? "Bonus" : "Toss-up"} ·{" "}
            {question.type === "shortAnswer"
              ? "Short answer"
              : "Multiple choice"}
            {item.mode === "multiplayer" &&
              (item.competition === "individual"
                ? " · Free-for-all"
                : " · Teams")}
          </div>
          <div className="line-clamp-1 text-sm group-open:line-clamp-none sm:text-base">
            <MathText text={question.prompt} />
          </div>
        </div>
        <span className="quiet hidden shrink-0 tabular-nums sm:inline">
          {(item.ms / 1000).toFixed(1)}s
        </span>
        <span className="w-10 text-right text-sm tabular-nums">
          {earned(item) >= 0 && "+"}
          {earned(item)}
        </span>
        <ChevronDown
          size={16}
          className="text-muted-foreground shrink-0 group-open:rotate-180"
        />
      </summary>
      <div className="flex flex-col gap-3 pb-5 pl-8">
        <div className="quiet flex items-center justify-between gap-4">
          <p className="wrap-anywhere">
            {outcomeLabels[outcome]}
            {response ? ` · You answered ${response}` : ""}
            {item.interrupt && " · Early buzz"}
            {item.adjusted ? " · Self-graded" : ""}
            {item.reading &&
              " · " +
                {
                  instant: "Instant",
                  words: "Word by word",
                  audio: "Audio only",
                }[item.reading]}
          </p>
          <BookmarkButton question={question} />
        </div>
        {question.choices.length > 0 && (
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            {question.choices.map((c) => (
              <div
                key={c.letter}
                className={cn(c.letter === question.answer && "positive")}
              >
                <b>{c.letter}</b> · <MathText text={c.answer} />
              </div>
            ))}
          </div>
        )}
        <BuzzReview
          question={question}
          point={item.buzz}
          canListen={expanded}
        />
        <Solution question={question} />
        <p className="text-muted-foreground text-xs">
          {new Date(item.at).toLocaleString()}
        </p>
      </div>
    </details>
  );
}

export function Summary({
  attempts,
  again,
  retry,
  exhausted,
}: {
  attempts: Attempt[];
  again: () => void;
  retry?: () => void;
  exhausted?: boolean;
}) {
  const rows = byTopic(attempts).filter((row) => row.total);
  const totals = summarize(attempts);
  const [showReview, setShowReview] = useState(attempts.length <= 3);
  return (
    <div className="fade-in flex flex-col gap-8">
      <h1 className="page-title">Set complete</h1>
      <div className="flex flex-col gap-3">
        <Totals attempts={attempts} />
        <p className="quiet">
          {rows.length === 1 && rows[0] && <>{topics[rows[0].topic]} · </>}
          {totals.seconds}s per answer
          {totals.skipped > 0 && <> · {totals.skipped} skipped</>}
          <span className="sm:hidden"> · Best streak {totals.best}</span>
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button onClick={again}>
          {exhausted ? "Continue with adaptive" : "Practice again"}
        </Button>
        {retry && (
          <Button variant="outline" onClick={retry}>
            Retry misses
          </Button>
        )}
      </div>
      <div className="divide-y">
        {rows.length > 1 && (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between py-3 font-medium">
              Scores by topic
              <ChevronDown
                size={16}
                className="text-muted-foreground group-open:rotate-180"
              />
            </summary>
            {rows.map((r) => (
              <div
                key={r.topic}
                className="flex items-center gap-3 border-t py-3 text-sm tabular-nums sm:gap-6"
              >
                <span className="flex-1">{topics[r.topic]}</span>
                <span className="text-muted-foreground">
                  {r.correct} / {r.total}
                </span>
                <span className="w-12 text-right">
                  {formatPercent(r.accuracy)}
                </span>
                <span className="w-16 text-right">{r.score} pts</span>
              </div>
            ))}
          </details>
        )}
        <section>
          <button
            className="flex w-full items-center justify-between py-3 font-medium"
            aria-expanded={showReview}
            onClick={() => setShowReview(!showReview)}
          >
            Review answers ({attempts.length})
            <ChevronDown
              size={16}
              className={cn(
                "text-muted-foreground",
                showReview && "rotate-180",
              )}
            />
          </button>
          {showReview &&
            attempts.map((item) => <AttemptRow key={item.id} item={item} />)}
        </section>
      </div>
    </div>
  );
}
