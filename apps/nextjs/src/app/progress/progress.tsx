"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookMarked,
  ChevronRight,
  CircleHelp,
  Download,
  Ellipsis,
  FileDown,
  FileUp,
  Flag,
} from "lucide-react";

import { Button } from "@scibo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@scibo/ui/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@scibo/ui/empty";
import { NativeSelect, NativeSelectOption } from "@scibo/ui/native-select";

import type {
  Attempt,
  Grouping,
  Profile,
  QuestionReport,
} from "~/lib/progress";
import type { Question, Topic } from "~/lib/questions";
import { Dialog, Loading } from "~/components/controls";
import { Restore, saveBackup } from "~/components/practice/backup";
import {
  allScores,
  ScoreFilters,
} from "~/components/practice/progress-filters";
import { exportReports } from "~/components/practice/report";
import { AttemptRow, Totals } from "~/components/practice/score";
import { MathText } from "~/components/prompt";
import { Solution } from "~/components/question";
import { downloadCSV } from "~/lib/download";
import { listeningGaps } from "~/lib/insights";
import { clearProfile, markQuestion, useProfile } from "~/lib/profile";
import {
  earned,
  focusTopic,
  formatPercent,
  issueLabels,
  missed,
  relevantHistory,
  scoreRows,
  summarize,
  visibleQuestions,
} from "~/lib/progress";
import { allTopics, answerText, matches, topics } from "~/lib/questions";
import { storeRun } from "~/lib/solo";

function exportHistory(attempts: Attempt[]) {
  downloadCSV("scibo-progress.csv", [
    [
      "Time",
      "Mode",
      "Competition",
      "Topic",
      "Type",
      "Format",
      "Question",
      "Response",
      "Answer",
      "Result",
      "Points",
      "Seconds",
      "Source",
      "Reading mode",
      "Pace",
      "Buzz ms",
      "Last word number",
      "Interrupted",
    ],
    ...attempts.map((a) => [
      new Date(a.at).toISOString(),
      a.mode,
      a.competition ?? "",
      topics[a.question.topic],
      a.question.bonus ? "Bonus" : "Toss-up",
      a.question.type,
      a.question.prompt,
      a.response,
      answerText(a.question),
      a.outcome,
      earned(a),
      a.ms / 1000,
      a.question.source,
      a.reading ?? "",
      a.pace ?? "",
      a.buzz?.ms ?? "",
      a.buzz?.word ?? "",
      a.interrupt ? "yes" : "",
    ]),
  ]);
}

interface ProgressProps {
  close?: () => void;
  round?: Attempt[];
}
export function Progress(props: ProgressProps) {
  const { profile, volatile } = useProfile();
  if (!profile) return <Loading label="Loading progress…" />;
  return <History {...props} profile={profile} volatile={volatile} />;
}

function SetScore({ round }: { round: Attempt[] }) {
  const { correct, total, accuracy, score } = summarize(round);
  return (
    <p className="quiet mt-1">
      This set ·{" "}
      {total
        ? `${correct} of ${total} correct · ${formatPercent(accuracy)} · ${score} pts`
        : "No answers scored yet"}
    </p>
  );
}

function History({
  profile,
  volatile,
  close,
  round,
}: ProgressProps & {
  profile: Profile;
  volatile: boolean;
}) {
  const [group, setGroup] = useState<Grouping>("topic");
  const [options, filter] = useState(allScores);
  const { period, mode, topic, kind, format, presentation } = options;
  const [view, setView] = useState("recent");
  const [extraRows, setExtraRows] = useState(0);
  const shown = (view === "recent" ? 3 : 10) + extraRows;
  const [restoring, setRestoring] = useState(false);
  const [clear, setClear] = useState(false);
  const [help, setHelp] = useState(false);
  const filters = {
    kind,
    format,
    topics: topic === "all" ? allTopics : [topic],
  };
  const from = period === "0" ? 0 : Date.now() - Number(period) * 86400000;
  const attempts = profile.attempts.filter(
    (a) =>
      a.at >= from &&
      (presentation === "all" || a.reading === presentation) &&
      (mode === "all" ||
        mode === a.mode ||
        (a.mode === "multiplayer" && (a.competition ?? "teams") === mode)) &&
      matches(a.question, filters),
  );
  const history = attempts.slice().reverse();
  const totals = summarize(attempts);
  const relevant = relevantHistory({ ...profile, attempts }, filters);
  const focus = focusTopic(relevant);
  const gap = presentation === "all" ? listeningGaps(relevant)[0] : undefined;
  const recommendation = gap ?? focus;
  const scores = scoreRows(attempts, group, filters).filter((r) => r.total > 0);
  const timeouts = attempts.filter((a) => a.outcome === "timeout").length;
  const early = attempts.filter((a) => a.interrupt && a.outcome !== "skipped");
  const reports = (profile.reports ?? [])
    .filter((r) => matches(r.question, filters))
    .sort((a, b) => b.at - a.at);
  const saved = visibleQuestions(profile.saved, profile.hidden).filter((q) =>
    matches(q, filters),
  );
  const hidden = profile.hidden.filter((q) => matches(q, filters));
  const misses = missed(relevantHistory(profile, filters));
  const book =
    view === "saved"
      ? saved
      : view === "reports"
        ? reports.map((r) => r.question)
        : hidden;
  const items = view === "recent" ? history : misses;
  const reading = view === "recent" || view === "missed";
  const size = reading ? items.length : book.length;

  // A drill started from the overlay needs a fresh practice session on the same route.
  const DrillLink = close ? "a" : Link;
  function drill(
    subject: Topic | "all",
    list = "adaptive",
    choices = filters,
    reading = presentation,
  ) {
    const query = new URLSearchParams({
      drill: list,
      kind: choices.kind,
      format: choices.format,
    });
    if (subject !== "all") query.set("topic", subject);
    if (reading !== "all") query.set("reading", reading);
    return "/?" + query.toString();
  }

  return (
    <div className="fade-in flex flex-col gap-7 sm:gap-9">
      <div className="flex items-center gap-3">
        {close ? (
          <button
            className="text-action -ml-2 size-9 justify-center"
            onClick={close}
            aria-label="Back to practice"
            title="Back to practice"
          >
            <ArrowLeft size={18} />
          </button>
        ) : (
          <Link
            href="/"
            className="text-action -ml-2 size-9 justify-center"
            aria-label="Back to practice"
            title="Back to practice"
          >
            <ArrowLeft size={18} />
          </Link>
        )}
        <div className="mr-auto">
          <h1 className="page-title">Progress</h1>
          {round && <SetScore round={round} />}
        </div>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Progress options">
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-max max-w-[min(18rem,90vw)]"
            align="end"
          >
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => setHelp(true)}>
                <CircleHelp />
                How scores work
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!attempts.length}
                onSelect={() => exportHistory(attempts)}
              >
                <Download />
                Export filtered CSV
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!reports.length}
                onSelect={() => exportReports(reports)}
              >
                <Flag />
                Export question reports
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={
                  !(
                    profile.attempts.length +
                    profile.saved.length +
                    profile.hidden.length +
                    (profile.presets?.length ?? 0) +
                    (profile.reports?.length ?? 0)
                  )
                }
                onSelect={() => saveBackup(profile)}
              >
                <FileDown />
                Back up all progress
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={volatile}
                onSelect={() => setRestoring(true)}
              >
                <FileUp />
                Restore backup
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setClear(true)}
              >
                Clear local progress
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ScoreFilters
        values={options}
        change={(v) => {
          filter(v);
          setExtraRows(0);
        }}
      />
      {totals.total ? (
        <>
          <Totals attempts={attempts} />
          {recommendation && (
            <div className="bg-muted/60 flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3">
              {gap ? (
                <>
                  <p className="text-sm">
                    <b className="font-semibold">{topics[gap.topic]}</b> ·{" "}
                    {gap.reading}% reading, {gap.listening}% listening
                    <span className="quiet mt-1 block">
                      Based on {gap.count} comparable questions in each mode.
                    </span>
                  </p>
                  <Button asChild>
                    <DrillLink
                      href={
                        drill(gap.topic, "adaptive", filters, "audio") +
                        "&length=5"
                      }
                    >
                      Practice by ear <ArrowRight data-icon="inline-end" />
                    </DrillLink>
                  </Button>
                </>
              ) : focus ? (
                <>
                  <p className="text-sm">
                    Focus on{" "}
                    <b className="font-semibold">{topics[focus.topic]}</b> ·{" "}
                    {focus.correct} of {focus.total} recent questions correct
                  </p>
                  <Button asChild>
                    <DrillLink href={drill(focus.topic)}>
                      Practice {topics[focus.topic]}{" "}
                      <ArrowRight data-icon="inline-end" />
                    </DrillLink>
                  </Button>
                </>
              ) : null}
            </div>
          )}
        </>
      ) : (
        <Empty className="py-5">
          <EmptyHeader>
            <EmptyTitle>
              {profile.attempts.length
                ? "No scores for these filters"
                : "Your first set starts here"}
            </EmptyTitle>
            <EmptyDescription>
              {profile.attempts.length
                ? "Change your filters or practice this selection."
                : "Answer questions to see your accuracy and points by topic."}
            </EmptyDescription>
          </EmptyHeader>
          <Button asChild>
            <DrillLink href={drill(topic)}>
              {topic === "all" ? "Start practice" : `Drill ${topics[topic]}`}{" "}
              <ArrowRight data-icon="inline-end" />
            </DrillLink>
          </Button>
        </Empty>
      )}

      {!!totals.total && (
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="section-title">Scores</h2>
            <NativeSelect
              aria-label="Group scores"
              value={group}
              onChange={(e) => setGroup(e.target.value as Grouping)}
            >
              <NativeSelectOption value="topic">By topic</NativeSelectOption>
              <NativeSelectOption value="reading">
                By reading mode
              </NativeSelectOption>
              <NativeSelectOption value="kind">
                By question type
              </NativeSelectOption>
              <NativeSelectOption value="format">
                By answer format
              </NativeSelectOption>
            </NativeSelect>
          </div>
          {!!scores.length && (
            <table className="w-full table-fixed text-left text-[13px] tabular-nums sm:text-sm">
              <thead className="text-muted-foreground">
                <tr className="[&>th]:pb-2 [&>th]:font-normal">
                  <th className="w-[31%] sm:w-[24%]">
                    {group === "topic"
                      ? "Topic"
                      : group === "format"
                        ? "Format"
                        : group === "reading"
                          ? "Reading"
                          : "Type"}
                  </th>
                  <th>Accuracy</th>
                  <th className="w-[20%] text-right sm:w-[14%]">Correct</th>
                  <th className="w-[17%] text-right sm:w-[12%]">Points</th>
                  <th className="hidden w-[12%] text-right sm:table-cell">
                    Avg. time
                  </th>
                  <th className="w-6 text-right sm:w-20">
                    <span className="max-sm:sr-only">Practice</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {scores.map((row) => (
                  <tr
                    className="group hover:bg-muted/40 relative border-t"
                    key={row.label}
                  >
                    <th className="py-3.5 pr-2 font-medium" scope="row">
                      {row.label}
                    </th>
                    <td>
                      <div className="flex items-center gap-2 lg:gap-3">
                        <div className="bg-muted hidden h-1.5 w-28 overflow-hidden rounded-full sm:block">
                          <div
                            className="bg-foreground/80 h-full rounded-full"
                            style={{ width: `${row.accuracy ?? 0}%` }}
                          />
                        </div>
                        {formatPercent(row.accuracy)}
                        {row.trend !== null && row.trend !== 0 && (
                          <span
                            title="Last 10 answers compared with the previous 10"
                            className="quiet hidden shrink-0 lg:inline"
                          >
                            {row.trend > 0 ? "+" : ""}
                            {row.trend} pp
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="text-muted-foreground text-right">
                      {row.total ? `${row.correct} / ${row.total}` : "—"}
                    </td>
                    <td className="text-right">
                      {row.total ? row.score : "—"}
                    </td>
                    <td className="text-muted-foreground hidden text-right sm:table-cell">
                      {row.total ? `${row.seconds}s` : "—"}
                    </td>
                    <td className="text-right">
                      <DrillLink
                        href={drill(
                          row.drill.topics.length === 1
                            ? (row.drill.topics[0] ?? "all")
                            : "all",
                          "adaptive",
                          row.drill,
                          row.reading,
                        )}
                        aria-label={`Drill ${row.label}`}
                        title={`Practice ${row.label}`}
                        className="text-muted-foreground group-hover:text-foreground focus-visible:after:ring-ring inline-flex min-h-9 min-w-6 items-center justify-end after:absolute after:inset-0 focus-visible:after:ring-2 sm:pr-1"
                      >
                        <ArrowUpRight size={16} />
                      </DrillLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!scores.length && group === "reading" && (
            <p className="quiet">
              No reading modes recorded for these attempts.
            </p>
          )}
          {(timeouts > 0 || early.length > 0) && (
            <p className="quiet mt-4">
              {[
                timeouts > 0 && `${timeouts} timed out`,
                early.length > 0 &&
                  `Early buzzes · ${early.filter((a) => a.outcome === "correct").length} / ${early.length} correct`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </section>
      )}
      {!!(
        profile.attempts.length ||
        profile.saved.length ||
        profile.hidden.length ||
        profile.reports?.length
      ) && (
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="section-title">Questions</h2>
            <NativeSelect
              aria-label="Question list"
              value={view}
              onChange={(e) => {
                setView(e.target.value);
                setExtraRows(0);
              }}
            >
              <NativeSelectOption value="recent">
                Recent ({attempts.length})
              </NativeSelectOption>
              <NativeSelectOption value="missed">
                Missed ({misses.length})
              </NativeSelectOption>
              <NativeSelectOption value="saved">
                Saved ({saved.length})
              </NativeSelectOption>
              <NativeSelectOption value="reports">
                Reports ({reports.length})
              </NativeSelectOption>
              <NativeSelectOption value="hidden">
                Hidden ({hidden.length})
              </NativeSelectOption>
            </NativeSelect>
          </div>
          {view !== "recent" && (
            <p className="quiet mb-3">
              {view === "reports" ? "Reports stay in this browser. " : ""}Lists
              include all dates and modes. Topic, format and type filters apply.
            </p>
          )}
          <div className="my-3 flex flex-wrap gap-2">
            {view === "reports" && reports.length > 0 && (
              <Button variant="outline" onClick={() => exportReports(reports)}>
                <Download data-icon="inline-start" />
                Export reports
              </Button>
            )}
            {!!misses.length && view !== "reports" && (
              <Button variant="outline" asChild>
                <DrillLink href={drill(topic, "missed")}>
                  Retry misses ({misses.length})
                </DrillLink>
              </Button>
            )}
            {!!saved.length && view !== "reports" && (
              <Button variant="outline" asChild>
                <DrillLink href={drill(topic, "saved")}>
                  <BookMarked data-icon="inline-start" />
                  Practice saved ({saved.length})
                </DrillLink>
              </Button>
            )}
          </div>
          {!size && <p className="quiet py-3">No questions in this view.</p>}
          {reading
            ? items
                .slice(0, shown)
                .map((item) => <AttemptRow key={item.id} item={item} />)
            : book
                .slice(0, shown)
                .map((item) => (
                  <LibraryRow
                    key={item.id}
                    question={item}
                    report={
                      view === "reports"
                        ? reports.find((r) => r.id === item.id)
                        : undefined
                    }
                    hidden={view === "hidden"}
                  />
                ))}
          {size > shown && (
            <Button
              variant="outline"
              className="mt-5"
              onClick={() => setExtraRows((n) => n + 10)}
            >
              Show more
            </Button>
          )}
        </section>
      )}
      <p className="quiet">
        {volatile
          ? "Can’t save new progress. Back up your answers before leaving."
          : "Progress is saved in this browser."}
      </p>
      {help && (
        <Dialog title="How scores work" close={() => setHelp(false)}>
          <p>
            Correct toss-ups earn 4 points and bonuses earn 10. Skips don’t
            count. Revealed answers count as misses until you mark them correct.
          </p>
          <p>
            Multiplayer counts your own answers and free-for-all penalties. For
            toss-ups, time is measured at the buzz.
          </p>
          <p>
            The change in percentage points compares the last ten answers with
            the previous ten. Reading scores exclude manual readers and older
            attempts without a recorded reading mode. Topic suggestions use your
            most recent answers to distinct questions.
          </p>
          <p>
            Use Back up all progress in the menu to transfer your data to
            another browser.
          </p>
        </Dialog>
      )}
      {restoring && (
        <Restore profile={profile} close={() => setRestoring(false)} />
      )}
      {clear && (
        <Dialog title="Clear local progress?" close={() => setClear(false)}>
          <p>
            This removes your attempts, bookmarks, hidden questions, saved
            drills, room presets, reports and current set from this browser. You
            can’t undo this.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setClear(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                clearProfile();
                storeRun(null);
                setClear(false);
              }}
            >
              Clear progress
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function LibraryRow({
  question,
  hidden,
  report,
}: {
  report?: QuestionReport;
  question: Question;
  hidden: boolean;
}) {
  return (
    <details className="group border-b py-4">
      <summary className="flex cursor-pointer items-center gap-3">
        <span className="min-w-0 flex-1">
          {report && (
            <span className="quiet mb-1 block">
              {issueLabels[report.issue]}
            </span>
          )}
          <MathText text={question.prompt} />
        </span>
        <ChevronRight size={16} className="group-open:rotate-90" />
      </summary>
      <div className="mt-3">
        {report?.note && <p className="mb-2 wrap-anywhere">{report.note}</p>}
        <Solution question={question}>
          {!report && (
            <button
              className="text-action"
              onClick={() =>
                markQuestion(hidden ? "hidden" : "saved", question)
              }
            >
              {hidden ? "Restore" : "Remove bookmark"}
            </button>
          )}
        </Solution>
      </div>
    </details>
  );
}
