"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@scibo/ui";

import type { Standing, View } from "~/lib/room/types";
import { points, topics } from "~/lib/questions";

export function rank(table: Standing[], score: number) {
  return table.findIndex((entry) => entry.score === score) + 1;
}

export function Leaders({ view: s }: { view: View }) {
  const leaders = s.standings.slice(0, 3);
  const own = s.standings.find((p) => p.id === s.me);
  if (own && !leaders.includes(own)) leaders[2] = own;
  const first = leaders[0];
  if (
    first &&
    s.standings.length > 2 &&
    s.standings.every((p) => p.score === first.score)
  ) {
    return (
      <div className="flex items-baseline justify-center gap-3">
        <span className="font-medium">All {s.standings.length} tied</span>
        <span className="text-lg font-semibold tabular-nums sm:text-xl">
          {first.score} pts
        </span>
      </div>
    );
  }
  // Keep the leader and the current player's rank legible at phone widths.
  const hideOnPhone = leaders[2]?.id === s.me ? 1 : 2;
  return (
    <div
      className="flex min-w-0 justify-center gap-4 sm:gap-10"
      aria-label="Leaders"
    >
      {leaders.map((p, i) => (
        <div
          key={p.id}
          className={cn(
            "flex min-w-0 items-baseline gap-1.5 sm:gap-2.5",
            i === hideOnPhone && "max-sm:hidden",
          )}
        >
          <span className="quiet tabular-nums">
            &#35;{rank(s.standings, p.score)}
          </span>
          <span
            className={cn(
              "truncate text-sm sm:text-base",
              p.id === s.me && "font-semibold",
            )}
          >
            {p.id === s.me ? "You" : p.name}
          </span>
          <span className="text-lg font-semibold tabular-nums sm:text-xl">
            {p.score}
          </span>
        </div>
      ))}
    </div>
  );
}

export function Leaderboard({
  view: s,
  compact,
}: {
  view: View;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const shorten = compact && s.standings.length > 5;
  const displayed =
    shorten && !expanded
      ? s.standings.filter((p, i) => i < 3 || p.id === s.me)
      : s.standings;
  return (
    <section className="flex flex-col">
      <h2 className="section-title mb-3">Standings</h2>
      {displayed.map((p) => {
        const counts = new Map<
          string,
          { correct: number; attempts: number; score: number }
        >();
        let buzzes = 0,
          won = 0,
          ms = 0,
          chances = 0,
          bonuses = 0,
          penalties = 0;
        for (const item of s.history) {
          const r = item.rulings.find((r) => r.id === p.id);
          if (!r || item.reason === "void") continue;
          if (item.bonus) {
            chances++;
            bonuses += Number(r.correct);
          } else {
            buzzes++;
            won += Number(r.correct);
            penalties += Number(r.penalty);
            ms += r.elapsed;
          }
          const topic = topics[item.question.topic];
          const row = counts.get(topic) ?? {
            correct: 0,
            attempts: 0,
            score: 0,
          };
          row.attempts++;
          row.correct += Number(r.correct);
          row.score += r.correct ? points(item.question) : r.penalty ? -4 : 0;
          counts.set(topic, row);
        }
        const left = !s.members.some((m) => m.id === p.id && m.seat === "play");
        return (
          <details key={p.id} className="group border-t py-3 tabular-nums">
            <summary className="flex cursor-pointer list-none items-center gap-3">
              <span className="quiet min-w-5">
                {rank(s.standings, p.score)}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium" title={p.name}>
                  {p.name}
                  {p.id === s.me && <span className="quiet ml-2">You</span>}
                  {left && <span className="quiet ml-2">Left</span>}
                </span>
              </div>
              <span className="shrink-0 font-semibold">{p.score} pts</span>
              <ChevronDown
                size={15}
                className="text-muted-foreground group-open:rotate-180"
              />
            </summary>
            <div className="mt-4 flex flex-col gap-2 pl-8 text-sm">
              <span className="quiet">
                {buzzes
                  ? won + " / " + buzzes + " toss-ups"
                  : chances
                    ? "No buzzes"
                    : "No attempts"}
                {chances > 0 && ` · ${bonuses} / ${chances} bonuses`}
              </span>
              {buzzes > 0 && (
                <p className="quiet">
                  Average buzz {(ms / buzzes / 1000).toFixed(1)}s · {penalties}{" "}
                  {penalties === 1 ? "penalty" : "penalties"}
                </p>
              )}
              {[...counts].map(([name, row]) => (
                <div key={name} className="flex gap-4">
                  <span className="flex-1">{name}</span>
                  <span>
                    {row.correct} / {row.attempts}
                  </span>
                  <span className="w-16 text-right">{row.score} pts</span>
                </div>
              ))}
              {!counts.size && (
                <p className="quiet">No completed answers yet.</p>
              )}
            </div>
          </details>
        );
      })}
      {shorten && (
        <button
          type="button"
          aria-expanded={expanded}
          className="text-action min-h-10 self-start"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show fewer" : `Show all ${s.standings.length} players`}
          <ChevronDown
            size={15}
            className={expanded ? "rotate-180" : undefined}
          />
        </button>
      )}
    </section>
  );
}
