"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown } from "lucide-react";

import { Button } from "@scibo/ui/button";

import type { RoomProps } from "./roster";
import type { Team, View } from "~/lib/room/types";
import { downloadCSV } from "~/lib/download";
import { useProfile } from "~/lib/profile";
import { matchMisses } from "~/lib/progress";
import { allTopics, answerText, points, topics } from "~/lib/questions";
import { reviewRounds } from "~/lib/room/results";
import { isTeam, other, teams } from "~/lib/room/types";
import { MathText } from "../prompt";
import { BookmarkButton, BuzzReview, Solution } from "../question";
import { Leaderboard, rank } from "./leaderboard";
import { RulingLine } from "./live";

function recipient(view: View, edit: View["adjustments"][number]) {
  return edit.team
    ? view.rules.names[edit.team]
    : (view.standings.find((p) => p.id === edit.player)?.name ?? "Player");
}

export function exportMatch(view: View) {
  const { names } = view.rules;
  const rows: (number | string)[][] = [
    view.rules.competition === "individual"
      ? ["Room", view.code, "Free-for-all"]
      : ["Room", view.code, names.A, view.scores.A, names.B, view.scores.B],
    ...view.standings.map((p) => [
      "Standing",
      rank(view.standings, p.score),
      p.name,
      p.score,
    ]),
    [
      "Number",
      "Type",
      "Topic",
      "Format",
      "Team",
      "Player",
      "Elapsed ms",
      "Response",
      "Decision",
      "Interrupt",
      "Points",
      "Opponent points",
      "Question",
      "Answer key",
      "Source",
    ],
  ];
  for (const row of view.history) {
    const q = row.question;
    const base = [
      row.index + 1,
      q.bonus ? "Bonus" : "Toss-up",
      topics[q.topic],
      q.type,
    ];
    const end = [q.prompt, answerText(q), q.source];
    if (!row.rulings.length)
      rows.push([...base, "", "", "", "", row.reason, "", 0, 0, ...end]);
    for (const r of row.rulings)
      rows.push([
        ...base,
        r.team ? names[r.team] : "",
        r.name,
        r.elapsed,
        r.response,
        r.correct
          ? "correct"
          : r.blurt
            ? "blurt"
            : r.timeout
              ? "timeout"
              : "incorrect",
        r.early ? "yes" : "no",
        r.correct ? points(q) : !r.team && r.penalty ? -4 : 0,
        r.team && r.penalty ? 4 : 0,
        ...end,
      ]);
  }
  for (const edit of view.adjustments)
    rows.push([
      edit.index + 1,
      "Adjustment",
      "",
      "",
      edit.team ? names[edit.team] : "",
      edit.team ? "" : recipient(view, edit),
      "",
      "",
      edit.label,
      "",
      edit.delta,
      0,
    ]);
  downloadCSV(`scibo-${view.code}.csv`, rows);
}

export function HistoryList({ view }: { view: View }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  return (
    <div className="flex flex-col gap-3">
      {!!view.adjustments.length && (
        <div className="flex flex-col gap-1">
          <h3 className="font-medium">Score adjustments</h3>
          {view.adjustments.map((edit, index) => (
            <p className="quiet wrap-anywhere" key={index}>
              No. {edit.index + 1} · {recipient(view, edit)}{" "}
              {edit.delta > 0 && "+"}
              {edit.delta} · {edit.label}
            </p>
          ))}
        </div>
      )}
      {!view.history.length && (
        <p className="quiet">Completed questions will appear here.</p>
      )}
      {view.history.map((item) => (
        <details
          key={view.match + item.question.id}
          onToggle={(e) => {
            const expanded = e.currentTarget.open;
            setOpen((prev) => {
              const next = new Set(prev);
              if (expanded) next.add(item.question.id);
              else next.delete(item.question.id);
              return next;
            });
          }}
          className="group border-b pb-3"
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-muted-foreground text-xs">
                {item.index + 1} · {item.bonus ? "Bonus" : "Toss-up"} ·{" "}
                {topics[item.question.topic]}
              </span>
              <span className="line-clamp-1 group-open:line-clamp-none">
                <MathText text={item.question.prompt} />
              </span>
            </div>
            <ChevronDown
              size={15}
              className="text-muted-foreground group-open:rotate-180"
            />
          </summary>
          <div className="mt-4 flex flex-col gap-3">
            {item.reason === "void" && <p className="quiet">Voided</p>}
            {item.reason === "time" && !item.rulings.at(-1)?.timeout && (
              <p className="quiet">No buzz</p>
            )}
            {item.rulings.map((r) => (
              <div key={r.id} className="flex flex-col gap-1">
                <RulingLine
                  ruling={r}
                  names={view.rules.names}
                  bonus={item.bonus}
                />
                <BuzzReview
                  question={item.question}
                  point={r.point}
                  name={r.id === view.me ? undefined : r.name}
                  canListen={
                    open.has(item.question.id) &&
                    (view.phase === "finished" ||
                      view.phase === "review" ||
                      view.phase === "halftime")
                  }
                />
              </div>
            ))}
            <div className="flex justify-between gap-2">
              <Solution question={item.question} />
              <BookmarkButton question={item.question} />
            </div>
          </div>
        </details>
      ))}
    </div>
  );
}

function teamStats(s: View, team: Team) {
  const active = s.history.filter((q) => q.reason !== "void");
  const tossups = active
    .filter((q) => !q.bonus)
    .flatMap((q) => q.rulings)
    .filter((r) => r.team === team);
  const bonuses = active
    .filter((q) => q.bonus)
    .flatMap((q) => q.rulings)
    .filter((r) => r.team === team);
  return {
    won: tossups.filter((r) => r.correct).length,
    buzzes: tossups.length,
    converted: bonuses.filter((r) => r.correct).length,
    chances: bonuses.length,
    penalties: tossups.filter((r) => r.penalty).length,
  };
}

function Stats({ view: s }: { view: View }) {
  const names = s.rules.names;
  const players = new Map<
    string,
    {
      name: string;
      team: Team;
      buzzes: number;
      won: number;
      ms: number;
      penalty: number;
      bonus: number;
    }
  >();
  for (const p of s.members) {
    if (isTeam(p.seat))
      players.set(p.seat + p.id, {
        name: p.name,
        team: p.seat,
        buzzes: 0,
        won: 0,
        ms: 0,
        penalty: 0,
        bonus: 0,
      });
  }
  const rows = new Map<string, { A: number; B: number }>();
  for (const q of s.history) {
    if (q.reason === "void") continue;
    const score = rows.get(q.question.topic) ?? { A: 0, B: 0 };
    for (const r of q.rulings) {
      if (!r.team) continue;
      const id = r.team + r.id;
      const stats = players.get(id) ?? {
        name: r.name,
        team: r.team,
        buzzes: 0,
        won: 0,
        ms: 0,
        penalty: 0,
        bonus: 0,
      };
      if (q.bonus) stats.bonus += Number(r.correct);
      else {
        stats.buzzes++;
        stats.won += Number(r.correct);
        stats.ms += r.elapsed;
        stats.penalty += Number(r.penalty);
      }
      if (r.correct) score[r.team] += points(q.question);
      if (r.penalty) score[other(r.team)] += 4;
      players.set(id, stats);
    }
    rows.set(q.question.topic, score);
  }
  return (
    <>
      <section className="grid grid-cols-2 gap-5 sm:gap-10">
        {teams.map((team) => {
          const stats = teamStats(s, team);
          const summary = [
            stats.buzzes && `${stats.won} / ${stats.buzzes} buzzes correct`,
            stats.chances && `${stats.converted} / ${stats.chances} bonuses`,
            stats.penalties &&
              `${stats.penalties} ${stats.penalties === 1 ? "penalty" : "penalties"}`,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <div key={team} className="flex min-w-0 flex-col gap-1">
              <h2 className="section-title flex flex-wrap items-center justify-between gap-x-2">
                <span className="truncate">{names[team]}</span>
                <span className="shrink-0 tabular-nums">
                  {s.scores[team]} pts
                </span>
              </h2>
              {summary && <p className="quiet">{summary}</p>}
            </div>
          );
        })}
      </section>
      <div className="divide-y">
        {!!players.size && (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between py-3 font-medium">
              Player stats{" "}
              <ChevronDown
                size={16}
                className="text-muted-foreground group-open:rotate-180"
              />
            </summary>
            <div className="sm:hidden">
              {[...players].map(([id, p]) => (
                <div
                  key={id}
                  className="flex flex-col gap-1.5 border-t py-3 text-sm tabular-nums"
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="min-w-0 truncate font-medium">
                      {p.name}
                    </span>
                    <span className="quiet min-w-0 truncate">
                      {names[p.team]}
                    </span>
                  </div>
                  <span>
                    {p.buzzes
                      ? p.won + " / " + p.buzzes + " toss-ups"
                      : "No buzzes"}{" "}
                    · {p.bonus} {p.bonus === 1 ? "bonus" : "bonuses"} won
                  </span>
                  {!!p.buzzes && (
                    <span className="quiet">
                      Average buzz {(p.ms / p.buzzes / 1000).toFixed(1)}s ·{" "}
                      {p.penalty} {p.penalty === 1 ? "penalty" : "penalties"}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-right text-sm whitespace-nowrap tabular-nums">
                <thead className="text-muted-foreground">
                  <tr className="[&>th]:pb-2 [&>th]:pl-4 [&>th]:font-normal">
                    <th className="text-left">Player</th>
                    <th>Team</th>
                    <th>Toss-ups</th>
                    <th>Avg. buzz</th>
                    <th>Penalties</th>
                    <th>Bonuses won</th>
                  </tr>
                </thead>
                <tbody>
                  {[...players].map(([id, p]) => (
                    <tr key={id} className="border-t [&>td]:py-3 [&>td]:pl-4">
                      <td className="text-left">{p.name}</td>
                      <td>{names[p.team]}</td>
                      <td>{p.buzzes ? `${p.won} / ${p.buzzes}` : "—"}</td>
                      <td>
                        {p.buzzes
                          ? (p.ms / p.buzzes / 1000).toFixed(1) + "s"
                          : "—"}
                      </td>
                      <td>{p.penalty}</td>
                      <td>{p.bonus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
        {!!rows.size && (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between py-3 font-medium">
              Points by topic{" "}
              <ChevronDown
                size={16}
                className="text-muted-foreground group-open:rotate-180"
              />
            </summary>
            <div className="text-muted-foreground grid grid-cols-[1.3fr_1fr_1fr] gap-3 pb-2 text-right text-sm">
              <span className="text-left">Topic</span>
              <span className="truncate">{names.A}</span>
              <span className="truncate">{names.B}</span>
            </div>
            {allTopics.map((topic) => {
              const score = rows.get(topic);
              return (
                score && (
                  <div
                    className="grid grid-cols-[1.3fr_1fr_1fr] gap-3 border-t py-3 text-right text-sm tabular-nums"
                    key={topic}
                  >
                    <span className="text-left">{topics[topic]}</span>
                    <span>{score.A}</span>
                    <span>{score.B}</span>
                  </div>
                )
              );
            })}
          </details>
        )}
      </div>
    </>
  );
}

export function Recap({ view: s, me, send, busy }: RoomProps) {
  const { profile, volatile } = useProfile();
  const misses = useMemo(
    () => (profile ? matchMisses(profile, s.match, me.id).length : 0),
    [profile, s.match, me.id],
  );
  const shared = reviewRounds(s.history).length;
  const [showHistory, setShowHistory] = useState(s.history.length <= 3);
  const individual = s.rules.competition === "individual";
  const tied = individual
    ? s.standings.length > 1 && s.standings[0]?.score === s.standings[1]?.score
    : s.scores.A === s.scores.B;
  const winner = individual
    ? s.standings[0]?.name
    : s.rules.names[s.scores.A > s.scores.B ? "A" : "B"];
  const contest =
    !s.reviewSet && (individual ? s.standings.length > 1 : s.twoTeams);
  const present = individual
    ? s.standings
        .filter((p) => p.score === s.standings[0]?.score)
        .every((p) => s.members.some((m) => m.id === p.id && m.seat === "play"))
    : teams.every((team) => s.members.some((p) => p.seat === team));
  return (
    <div className="fade-in flex flex-col gap-6 sm:gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="page-title wrap-anywhere">
          {s.reviewSet
            ? "Review complete"
            : !contest
              ? "Practice complete"
              : tied
                ? "Tie game"
                : `Winner · ${winner}`}
        </h1>
        <div className="flex flex-wrap gap-2">
          {me.id === s.host && (
            <>
              {tied && contest && present && s.count < 60 && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => send({ action: "tieBreak" })}
                >
                  {individual ? "Sudden death" : "Play tiebreak"}
                </Button>
              )}
              <Button disabled={busy} onClick={() => send({ action: "lobby" })}>
                Rematch
              </Button>
            </>
          )}
        </div>
      </div>
      {tied && contest && (
        <p className="quiet">
          {!present ? (
            "Tiebreak unavailable because a tied player or team has left."
          ) : s.count >= 60 ? (
            "Match limit reached. Start a rematch to play again."
          ) : (
            <>
              {individual
                ? "Only players tied for first can buzz. The first correct toss-up wins."
                : "Play up to five more toss-ups to break the tie."}
              {s.rules.packet &&
                " Tiebreaks use fresh toss-ups across rounds with the same topics and answer format."}
            </>
          )}
        </p>
      )}
      {individual ? <Leaderboard view={s} compact /> : <Stats view={s} />}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="section-title">
            <button
              type="button"
              className="flex min-h-10 items-center gap-2"
              aria-expanded={showHistory}
              onClick={() => setShowHistory(!showHistory)}
            >
              Match review ({s.history.length})
              <ChevronDown
                size={16}
                className={showHistory ? "rotate-180" : undefined}
              />
            </button>
          </h2>
          <div className="flex flex-wrap gap-2">
            {shared > 0 && s.host === me.id && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                title="Start a new set with the questions everyone missed"
                onClick={() => send({ action: "practiceTogether" })}
              >
                Practice together ({shared})
              </Button>
            )}
            {misses > 0 && (
              <Button variant="outline" size="sm" asChild>
                <Link
                  href={{
                    pathname: "/",
                    query: { drill: "missed", match: s.match, player: me.id },
                  }}
                  target={volatile ? undefined : "_blank"}
                  rel="noopener"
                >
                  Retry my misses ({misses}){" "}
                  <ArrowUpRight data-icon="inline-end" />
                </Link>
              </Button>
            )}
          </div>
        </div>
        {showHistory && <HistoryList view={s} />}
      </section>
    </div>
  );
}
