"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  CircleHelp,
  CircleX,
  CornerDownLeft,
  Keyboard,
  Pause,
  Timer,
  Volume2,
} from "lucide-react";

import { cn } from "@scibo/ui";
import { Button } from "@scibo/ui/button";
import { DialogContent, DialogTitle, Dialog as Root } from "@scibo/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@scibo/ui/empty";
import { Kbd } from "@scibo/ui/kbd";

import type { Attempt, Outcome, Profile, Settings } from "~/lib/progress";
import type { Question as Item } from "~/lib/questions";
import type { Run, Selection } from "~/lib/solo";
import { Buzzer } from "~/components/buzzer";
import { Clock, Dialog, Loading, useKeys, useNow } from "~/components/controls";
import { Dictate } from "~/components/dictate";
import { Navigation } from "~/components/navigation";
import { QuestionMenu } from "~/components/practice/question-menu";
import { Summary } from "~/components/practice/score";
import { SettingsDialog } from "~/components/practice/settings";
import { MathText } from "~/components/prompt";
import {
  BookmarkButton,
  BuzzReview,
  DetailsToggle,
  Listen,
  Question,
  RepeatBonus,
  Solution,
} from "~/components/question";
import { isCorrect } from "~/lib/grading";
import { clearedAt, recordAttempts, useProfile } from "~/lib/profile";
import {
  candidates,
  formatPercent,
  missed,
  outcomeLabels,
  summarize,
  visibleQuestions,
} from "~/lib/progress";
import { answerText, points, readingLength } from "~/lib/questions";
import {
  audioPrompt,
  buzzPoint,
  readingMode,
  readingSpeed,
} from "~/lib/reading";
import {
  advance,
  clockState,
  earnedBonus,
  finishReading,
  launch,
  rememberFilters,
  repeatBonus,
  resume,
  startSet,
  storeRun,
  turnKey,
  wordReadingEnd,
} from "~/lib/solo";
import { enableReading, prepareReading, useReading } from "~/lib/use-reading";

const Progress = dynamic(
  () => import("./progress/progress").then((m) => m.Progress),
  { loading: () => <Loading label="Loading progress…" /> },
);

function SetProgress({ round, open }: { round: Attempt[]; open: () => void }) {
  const { accuracy, correct, total } = summarize(round);
  const label = total
    ? `This set · ${correct} of ${total} correct (${formatPercent(accuracy)})`
    : "This set · No answers scored yet";
  return (
    <button
      type="button"
      aria-label="Progress"
      aria-haspopup="dialog"
      aria-description={label}
      title={`Progress · ${label}`}
      onClick={open}
      className="text-muted-foreground hover:text-foreground mr-2 flex h-9 items-center gap-2 rounded-full tabular-nums"
    >
      <span className="text-sm">{formatPercent(accuracy)}</span>
      <svg
        className="size-5 -rotate-90"
        viewBox="0 0 36 36"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        aria-hidden
      >
        <circle cx="18" cy="18" r="16" className="opacity-25" />
        {!!accuracy && (
          <circle
            cx="18"
            cy="18"
            r="16"
            className="text-green-600 motion-safe:transition-[stroke-dasharray] dark:text-green-400"
            pathLength="100"
            strokeDasharray={`${accuracy} 100`}
            strokeLinecap="round"
          />
        )}
      </svg>
    </button>
  );
}

export function HomeClient() {
  const { profile, volatile } = useProfile();
  const cleared = profile ? clearedAt() : 0;
  return (
    <>
      {volatile && (
        <p className="quiet mt-4" role="alert">
          Can’t save new progress. Back up your answers in Progress before
          leaving.
        </p>
      )}
      {profile ? (
        <Practice key={cleared} profile={profile} cleared={cleared} />
      ) : (
        <Loading />
      )}
    </>
  );
}

function Practice({ profile, cleared }: { profile: Profile; cleared: number }) {
  const params = useSearchParams();
  const [initial] = useState(() => launch(params, profile, cleared));
  const [run, setRun] = useState<Run | null>(initial.run);
  const [request, setRequest] = useState<{
    settings: Settings;
    retry?: Item[];
    selection?: Selection;
  } | null>(
    initial.run ? null : { settings: initial.settings, retry: initial.retry },
  );
  const [playAudio, setPlayAudio] = useState(false);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<
    "settings" | "keys" | "pause" | "progress" | null
  >(initial.run?.pause ? "pause" : null);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("timeout"), 15000);
    const signal = controller.signal;
    setError("");
    void startSet(
      request.settings,
      profile,
      signal,
      request.retry,
      request.selection,
    )
      .then((created) => {
        if (signal.aborted) return;
        if (location.search.includes("drill=")) {
          storeRun(created, cleared);
          window.history.replaceState(null, "", "/");
        }
        setRun(created);
        setRequest(null);
      })
      .catch((e: unknown) => {
        if (signal.aborted && signal.reason !== "timeout") return;
        setError(
          signal.aborted || !(e instanceof Error)
            ? "Couldn’t connect. Try again."
            : e.message,
        );
      });
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [request, profile, cleared]);

  useEffect(() => {
    storeRun(run, cleared);
  }, [run, cleared]);

  function begin(settings: Settings, retry?: Item[], selection?: Selection) {
    setPanel(null);
    setRun(null);
    const audio = readingMode(settings) === "audio";
    if (audio) enableReading();
    setPlayAudio(audio);
    setError("");
    if (!retry) rememberFilters(settings);
    setRequest({ settings, retry, selection });
    window.scrollTo(0, 0);
  }
  function open(name: typeof panel) {
    if (run && !run.finished && !run.pause)
      setRun({ ...run, pause: Date.now() });
    setPanel(name);
  }
  function close() {
    if (run) setRun(resume(run, Date.now()));
    setPanel(null);
  }

  const session = run?.id;
  const round = useMemo(
    () =>
      session ? profile.attempts.filter((a) => a.session === session) : [],
    [profile.attempts, session],
  );
  const retryQuestions = run?.finished
    ? visibleQuestions(
        missed(round).map((a) => a.question),
        profile.hidden,
      )
    : [];
  const exhausted =
    run?.finished &&
    (run.settings.mode === "missed" || run.settings.mode === "saved") &&
    candidates([], run.settings, profile).length === 0;
  const item = run ? round.find((a) => a.id === turnKey(run)) : undefined;
  // Only choose the next prompt after grading so an adaptive set can
  // respond to the latest result. Render its audio while reviewing.
  const prepared = useRef<{ key: string; next: Run } | null>(null);
  const readyKey = item ? item.id + "-" + item.outcome : undefined;
  useEffect(() => {
    if (!run || !readyKey || run.finished || !playAudio) {
      prepared.current = null;
      return;
    }
    if (run.pause) return;
    const cached = prepared.current;
    if (
      cached?.key === readyKey &&
      visibleQuestions([cached.next.current], profile.hidden).length
    )
      return;
    prepared.current = null;
    const next = advance(run, profile, round);
    if (next.finished) return;
    prepared.current = { key: readyKey, next };
    prepareReading(next.current.id, readingSpeed(next.settings));
  }, [run, readyKey, profile, round, playAudio]);
  useKeys((event) => {
    if (event.key === "?") open("keys");
    if (event.key.toLowerCase() === "p" && run && !run.finished) open("pause");
  });

  return (
    <>
      {run && !run.finished && (
        <div className="absolute top-3 right-4 flex gap-1 sm:top-5 sm:right-6">
          <SetProgress round={round} open={() => open("progress")} />
          <button
            className="icon-action"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={() => open("keys")}
          >
            <Keyboard size={16} />
          </button>
          <button
            className="icon-action"
            aria-label="Pause practice"
            title="Pause practice (P)"
            onClick={() => open("pause")}
          >
            <Pause size={17} />
          </button>
        </div>
      )}
      <main className="page-width my-auto pt-16 pb-10 sm:pt-36 sm:pb-8">
        {!run ? (
          error ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No questions available</EmptyTitle>
                <EmptyDescription role="alert">{error}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row justify-center gap-3">
                <Button
                  variant="outline"
                  onClick={() =>
                    setRequest({
                      settings: request?.settings ?? initial.settings,
                      retry: request?.retry,
                    })
                  }
                >
                  Try again
                </Button>
                <Button onClick={() => open("settings")}>
                  Change settings
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <Loading />
          )
        ) : run.finished ? (
          <Summary
            attempts={round}
            exhausted={exhausted}
            again={() =>
              begin(
                exhausted
                  ? { ...run.settings, mode: "adaptive" }
                  : run.settings,
              )
            }
            retry={
              retryQuestions.length
                ? () =>
                    begin(
                      {
                        ...run.settings,
                        ...(run.settings.paired
                          ? { kind: "both", paired: false, format: "both" }
                          : {}),
                        mode: "missed",
                      },
                      retryQuestions,
                    )
                : undefined
            }
          />
        ) : (
          <Solo
            key={turnKey(run)}
            run={run}
            setRun={setRun}
            result={item}
            playAudio={playAudio}
            allowAudio={() => setPlayAudio(true)}
            next={() => {
              setRun(
                prepared.current && prepared.current.key === readyKey
                  ? { ...prepared.current.next, started: Date.now() }
                  : advance(run, profile, round),
              );
              window.scrollTo(0, 0);
            }}
          />
        )}
      </main>
      <Navigation
        settings={() => open("settings")}
        showProgress={!run || !!run.finished}
      />
      {panel === "progress" && (
        <Root
          open
          onOpenChange={(value) => {
            if (!value) close();
          }}
        >
          <DialogContent
            aria-describedby={undefined}
            showCloseButton={false}
            className="bg-background block h-dvh max-w-none overflow-y-auto overscroll-contain rounded-none p-0 text-base sm:max-w-none"
          >
            <DialogTitle className="sr-only">Practice progress</DialogTitle>
            <div className="page-width py-8 sm:py-14">
              <Progress close={close} round={round} />
            </div>
          </DialogContent>
        </Root>
      )}
      {panel === "settings" && (
        <SettingsDialog
          initial={run?.settings ?? request?.settings ?? initial.settings}
          profile={profile}
          inProgress={!!round.length && !run?.finished}
          close={close}
          start={(s, selection) => begin(s, undefined, selection)}
        />
      )}
      {panel === "keys" && (
        <Dialog title="Keyboard shortcuts" close={close}>
          <div className="divide-y">
            {[
              ["Select a choice", "W X Y Z"],
              ["Select by position", "1 2 3 4"],
              ["Check or continue", "Enter"],
              ["Buzz in", "Space"],
              ["Pause", "P"],
              ["Shortcuts", "?"],
            ].map(([label, keys]) => (
              <div key={label} className="flex justify-between py-3 text-sm">
                {label}
                <div className="flex gap-1">
                  {keys?.split(" ").map((key) => <Kbd key={key}>{key}</Kbd>)}
                </div>
              </div>
            ))}
          </div>
          <p className="quiet">
            While typing, only Enter submits your answer. Press Esc to close a
            dialog.
          </p>
        </Dialog>
      )}
      {panel === "pause" && (
        <Dialog title="Practice paused" close={close}>
          <p className="quiet">
            {run && (
              <>
                {run.settings.paired ? "Round" : "Question"} {run.index + 1} of{" "}
                {run.limit} · {summarize(round).score} pts
              </>
            )}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {run && round.length > 0 && (
              <Button
                variant="ghost"
                onClick={() => {
                  setRun({ ...run, finished: true, pause: undefined });
                  setPanel(null);
                }}
              >
                End set
              </Button>
            )}
            <Button variant="outline" onClick={() => open("settings")}>
              Settings
            </Button>
            <Button onClick={close}>Resume</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Solo({
  run,
  setRun,
  result,
  next,
  playAudio,
  allowAudio,
}: {
  playAudio: boolean;
  allowAudio: () => void;
  run: Run;
  setRun: (run: Run) => void;
  result?: Attempt;
  next: () => void;
}) {
  const { current, index, limit, response } = run;
  const [details, setDetails] = useState(false);
  const now = useNow(
    !run.pause &&
      !result &&
      (run.settings.clock !== "untimed" ||
        readingMode(run.settings) === "words"),
    100,
    run.settings.clock === "untimed" && readingMode(run.settings) === "words"
      ? wordReadingEnd(run)
      : Infinity,
  );
  const timing = clockState(run, now);
  const due = timing.remaining <= 0 && !run.pause && !result;
  const bonus = earnedBonus(run, result);
  const final = !bonus && index + 1 >= limit;

  const audio = useReading({
    request:
      timing.listening && !result && playAudio
        ? { id: current.id, speed: readingSpeed(run.settings) }
        : null,
    paused: !!run.pause,
    onStart: () => {
      if (run.repeatStarted === undefined)
        setRun({ ...run, started: Date.now() });
    },
    onEnd: () => setRun(finishReading(run, Date.now())),
  });
  const waiting = timing.listening && (!playAudio || !audio.playing);
  const audioStatus = audio.problem
    ? "Couldn’t play the question."
    : timing.listening
      ? !playAudio
        ? "Ready to listen?"
        : !audio.playing
          ? "Preparing audio…"
          : run.repeatStarted !== undefined
            ? "Repeating the full bonus…"
            : "Listen to the question…"
      : timing.needsBuzz
        ? "Buzz in when ready."
        : "What’s your answer?";
  const answering = !result && !timing.needsBuzz && !timing.listening;
  const instructions = waiting
    ? "Audio practice"
    : timing.reading
      ? "Reading"
      : timing.needsBuzz
        ? "Buzz in"
        : "Answer";
  const correct = result?.outcome === "correct";
  const adjustable =
    result &&
    result.outcome !== "skipped" &&
    (current.type === "shortAnswer" || !response);
  const canListen =
    run.settings.clock !== "buzzer" &&
    !timing.aloud &&
    !timing.reading &&
    !run.pause &&
    !result;

  function adjust() {
    if (result)
      recordAttempts([
        {
          ...result,
          adjusted: true,
          outcome: correct ? "incorrect" : "correct",
        },
      ]);
  }

  function grade(outcome: Outcome) {
    if (result || run.pause) return;
    const at = Date.now();
    if (at >= timing.deadline) outcome = "timeout";
    recordAttempts([
      {
        id: turnKey(run),
        reading: readingMode(run.settings),
        pace: run.settings.clock,
        session: run.id,
        mode: "solo",
        question: current,
        at,
        response: response.trim(),
        ms: Math.max(
          0,
          Math.min(timing.deadline, run.repeatStarted ?? at) - run.started,
        ),
        outcome,
        interrupt: !!run.buzz && run.buzz < timing.readEnd,
        buzz: run.buzz
          ? {
              ...buzzPoint(
                current,
                run.settings,
                run.buzzOffset ?? run.buzz - run.started,
                run.buzz < timing.readEnd,
              ),
              ...(run.buzzWord ? { word: run.buzzWord } : {}),
            }
          : undefined,
      },
    ]);
  }
  function submit() {
    if (answering && response.trim())
      grade(isCorrect(current, response) ? "correct" : "incorrect");
  }
  function buzz() {
    if (!timing.needsBuzz || result || run.pause || waiting) return;
    if (Date.now() >= timing.deadline) grade("timeout");
    else {
      const at = Date.now();
      setRun({
        ...run,
        buzz: at,
        buzzOffset:
          timing.aloud && timing.reading ? audio.offsetMs() : undefined,
        buzzWord:
          readingMode(run.settings) === "words" && at < timing.readEnd
            ? readingLength(timing.visible)
            : undefined,
      });
    }
  }
  useEffect(() => {
    if (due) grade("timeout");
  });
  useKeys((event) => {
    if (event.key === " " && timing.needsBuzz && !result) {
      event.preventDefault();
      buzz();
    }
    if (event.key === "Enter" && result) {
      event.preventDefault();
      next();
    }
  });

  return (
    <section
      className={cn(
        "fade-in flex flex-col gap-8 sm:gap-10",
        timing.needsBuzz && !result && "min-h-[min(65dvh,34rem)]",
      )}
      aria-label="Solo practice"
    >
      {run.settings.clock !== "untimed" && !result && (
        <div className="quiet flex items-center gap-2">
          <Timer size={16} />
          {instructions}
          {!timing.reading && <Clock ms={timing.remaining} />}
        </div>
      )}

      <Question
        question={
          result
            ? current
            : timing.aloud
              ? audioPrompt(current, audioStatus, answering)
              : timing.visible
        }
        selection={response}
        buzzWord={result?.buzz?.word}
        correct={result ? current.answer : undefined}
        onSelect={
          answering ? (val) => setRun({ ...run, response: val }) : undefined
        }
        onSubmit={submit}
        focus={!!run.buzz || index > 0 || timing.aloud}
        interrupted={!!run.buzz && run.buzz < timing.readEnd}
        dictation={
          answering && (
            <Dictate
              question={timing.aloud ? current : timing.visible}
              onText={(val) => setRun({ ...run, response: val })}
              disabled={!!run.pause}
              interrupted={!!run.buzz && run.buzz < timing.readEnd}
            />
          )
        }
        tools={
          <>
            {canListen && (
              <Listen
                question={current}
                speed={readingSpeed(run.settings)}
                disabled={!!run.pause}
              />
            )}
            <BookmarkButton question={current} />
            {result && (
              <QuestionMenu
                question={current}
                markIncorrect={adjustable && correct ? adjust : undefined}
              />
            )}
          </>
        }
      />
      {timing.listening && !result && (!playAudio || audio.problem) && (
        <div className="flex flex-wrap items-center gap-4">
          <Button
            onClick={() => {
              enableReading();
              if (audio.problem) audio.retry();
              else allowAudio();
            }}
          >
            <Volume2 data-icon="inline-start" />
            {audio.problem ? "Retry audio" : "Start reading"}
          </Button>
          {audio.problem && (
            <p className="quiet" role="alert">
              Check your sound and connection, then retry or change the reading
              mode in Settings.
            </p>
          )}
        </div>
      )}
      {timing.canRepeat && !result && (
        <div>
          <RepeatBonus
            onRepeat={() => {
              enableReading();
              setRun(repeatBonus(run, Date.now()));
              allowAudio();
            }}
          />
        </div>
      )}
      {result ? (
        <div className="fade-in flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex min-w-0 flex-1 basis-36 flex-col gap-1"
              role="status"
            >
              <div
                className={cn(
                  "flex items-center gap-2 font-medium",
                  correct
                    ? "positive"
                    : result.outcome === "skipped" ||
                        result.outcome === "revealed"
                      ? "text-muted-foreground"
                      : "negative",
                )}
              >
                {correct ? (
                  <CheckCircle2 size={18} />
                ) : result.outcome === "skipped" ||
                  result.outcome === "revealed" ? (
                  <CircleHelp size={18} />
                ) : (
                  <CircleX size={18} />
                )}
                {outcomeLabels[result.outcome]}
                {correct && ` · +${points(current)} pts`}
              </div>
              <div
                className={
                  current.choices.length
                    ? "sr-only"
                    : "font-medium wrap-anywhere"
                }
              >
                <MathText text={answerText(current)} />
              </div>
            </div>
            <Button size="lg" onClick={next}>
              {final ? "See results" : bonus ? "Play bonus" : "Next question"}
              <ArrowRight data-icon="inline-end" />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {adjustable && !correct && (
              <button className="text-action min-h-8" onClick={adjust}>
                I got it right
              </button>
            )}
            <DetailsToggle open={details} toggle={() => setDetails(!details)} />
          </div>
          {details && (
            <div className="flex flex-col gap-2">
              <p className="quiet wrap-anywhere">
                {response &&
                  (current.type === "shortAnswer" ||
                    !/^[wxyz]$/i.test(response)) && (
                    <>Your answer · {response} · </>
                  )}
                {(result.ms / 1000).toFixed(1)}s
              </p>
              <BuzzReview
                question={current}
                point={result.buzz}
                canListen={!run.pause}
              />
              {result.interrupt && !correct && (
                <p className="quiet">
                  An incorrect early buzz gives the opposing team 4 points in a
                  scrimmage.
                </p>
              )}
              <Solution question={current} hideKey hideReport />
            </div>
          )}
        </div>
      ) : (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 sm:pt-1",
            timing.needsBuzz && "bg-background sticky bottom-0 mt-auto py-3",
          )}
        >
          <button
            onClick={() => grade("revealed")}
            className="text-action min-h-10"
          >
            Show answer
          </button>
          <div
            className={cn(
              "flex items-center gap-2 sm:gap-5",
              timing.needsBuzz && "contents sm:flex",
            )}
          >
            <button
              className="text-action min-h-10 px-1"
              onClick={() => grade("skipped")}
            >
              Skip
            </button>
            {waiting ||
            (!timing.needsBuzz &&
              timing.listening) ? null : timing.needsBuzz ? (
              <Buzzer buzz={buzz} />
            ) : (
              <Button
                size="lg"
                variant={response.trim() ? "default" : "outline"}
                disabled={!response.trim()}
                onClick={submit}
              >
                Check answer{" "}
                <CornerDownLeft
                  data-icon="inline-end"
                  className="hidden sm:block"
                />
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
