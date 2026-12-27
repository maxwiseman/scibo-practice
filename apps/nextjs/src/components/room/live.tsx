"use client";

import { useState } from "react";
import { ArrowRight, Check, Flag, SendHorizontal, X } from "lucide-react";

import { cn } from "@scibo/ui";
import { Button } from "@scibo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@scibo/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@scibo/ui/field";
import { Input } from "@scibo/ui/input";

import type { RoomProps } from "./roster";
import type { PromptData } from "~/lib/questions";
import type { Ruling, View } from "~/lib/room/types";
import { answerText, points, readThrough, topics } from "~/lib/questions";
import { audioPrompt, readingMode, readingSpeed } from "~/lib/reading";
import {
  audioRoom,
  canAnswer,
  canBuzz,
  canRepeat,
  CHALLENGE_LIMIT,
  isReader,
  isTeam,
  needsRecording,
  other,
  waitingForRecognition,
} from "~/lib/room/types";
import { enableReading } from "~/lib/use-reading";
import { Buzzer } from "../buzzer";
import { Clock, useKeys } from "../controls";
import { Dictate } from "../dictate";
import { MathText } from "../prompt";
import {
  BookmarkButton,
  BuzzReview,
  DetailsToggle,
  Listen,
  Question,
  RepeatBonus,
  Solution,
} from "../question";

export function RulingLine({
  ruling: r,
  bonus,
  names,
}: {
  ruling: Ruling;
  bonus: boolean;
  names: View["rules"]["names"];
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {r.correct ? (
        <Check size={16} className="positive" />
      ) : (
        <X size={16} className="negative" />
      )}
      <span className="font-medium wrap-anywhere">{r.name}</span>
      {r.response && <span className="wrap-anywhere">“{r.response}”</span>}
      <span className="text-muted-foreground">
        {r.blurt
          ? "Blurt"
          : r.timeout
            ? "Out of time"
            : r.correct
              ? "Correct"
              : "Incorrect"}
        {r.early && " · Interruption"}
      </span>
      {r.correct && (
        <span className="positive">
          +{points({ bonus })} {r.team ? names[r.team] : "pts"}
        </span>
      )}
      {r.penalty && (
        <span className="font-medium">
          {r.team ? `+4 ${names[other(r.team)]}` : "−4 pts"}
        </span>
      )}
    </div>
  );
}

function Discussion({ view: s, send, busy }: RoomProps) {
  const [draft, setDraft] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <div
        aria-live="polite"
        className="flex max-h-28 flex-col-reverse gap-1 overflow-y-auto text-sm"
      >
        {[...s.messages].reverse().map((msg, index) => (
          <p className="wrap-anywhere" key={s.messages.length - index}>
            <span className="mr-2 font-medium">{msg.name}</span>
            {msg.text}
          </p>
        ))}
      </div>
      <form
        className="flex items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (draft.trim() && (await send({ action: "message", text: draft })))
            setDraft("");
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="suggestion">Team discussion</FieldLabel>
            <Input
              id="suggestion"
              placeholder="Suggest an answer to your team…"
              autoComplete="off"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={180}
            />
          </Field>
        </FieldGroup>
        <Button
          type="submit"
          size="icon"
          variant="outline"
          aria-label="Send suggestion"
          disabled={!draft.trim() || busy}
        >
          <SendHorizontal />
        </Button>
      </form>
    </div>
  );
}

function ReaderPanel({
  view: s,
  send,
  busy,
  now,
  disconnected,
  me,
}: RoomProps) {
  const q = s.solution;
  if (!q) return null;
  const judging = s.phase === "answer";
  const recognize = waitingForRecognition(s);
  return (
    <div className="flex flex-col gap-4">
      <div className="bg-muted/60 rounded-lg p-4 text-sm">
        <div className="text-muted-foreground mb-2">Moderator only</div>
        <MathText text={answerText(q)} />
        {!!q.pronunciations.length && (
          <p className="quiet mt-2">
            Pronunciation · {q.pronunciations.join(", ")}
          </p>
        )}
      </div>
      {s.alerts
        .filter(
          (alert, index) =>
            !s.alerts.slice(index + 1).some((a) => a.id === alert.id),
        )
        .map((alert) => (
          <div
            role="status"
            key={alert.id + alert.stage}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
          >
            <div>
              <p className="font-medium">Possible blurt · {alert.name}</p>
              <p className="quiet">
                {alert.stage === "beforeBuzz"
                  ? "Sound before a buzz"
                  : "Sound before recognition"}
                . Verify before ruling.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => send({ action: "dismissAlert", id: alert.id })}
              >
                Dismiss
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => send({ action: "callBlurt", id: alert.id })}
              >
                Call blurt
              </Button>
            </div>
          </div>
        ))}
      <div className="flex flex-wrap items-center gap-3">
        {s.readEnd === null && !s.buzz && (
          <>
            <Button onClick={() => send({ action: "read" })} disabled={busy}>
              Finished reading
            </Button>
            {!disconnected && (
              <Listen
                question={q}
                speed={readingSpeed(s.rules)}
                autoPlay={!!s.repeat}
                disabled={busy}
                onComplete={() => void send({ action: "read" })}
              />
            )}
          </>
        )}
        {canRepeat(s, me, now) && (
          <RepeatBonus
            onRepeat={() => {
              enableReading();
              void send({ action: "repeat" });
            }}
            disabled={busy}
          />
        )}
        {s.phase === "open" && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" disabled={busy}>
                Blurt
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-max max-w-[min(18rem,90vw)]"
              align="start"
            >
              <DropdownMenuLabel>Who blurted?</DropdownMenuLabel>
              <DropdownMenuGroup>
                {s.members
                  .filter((p) => canBuzz(s, p))
                  .map((p) => (
                    <DropdownMenuItem
                      key={p.id}
                      onSelect={() => send({ action: "manualBlurt", id: p.id })}
                    >
                      {p.name}
                      {isTeam(p.seat) && (
                        <span className="quiet ml-auto">
                          {s.rules.names[p.seat]}
                        </span>
                      )}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {recognize && (
          <Button disabled={busy} onClick={() => send({ action: "recognize" })}>
            Recognize {s.buzz?.name}
          </Button>
        )}
        {judging && !recognize && (
          <>
            {q.bonus && s.deadline !== null && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => send({ action: "bonusBegan" })}
              >
                Answer started
              </Button>
            )}
            {q.bonus && s.bonusBegan !== null && (
              <span className="quiet">
                {s.rules.competition === "individual"
                  ? "Player answering"
                  : "Captain answering"}
              </span>
            )}
            <Button
              disabled={busy}
              onClick={() => send({ action: "rule", verdict: "correct" })}
            >
              <Check data-icon="inline-start" />
              Correct
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => send({ action: "rule", verdict: "incorrect" })}
            >
              <X data-icon="inline-start" />
              Incorrect
            </Button>
            {s.buzz && (
              <span className="quiet">
                {Math.max(
                  0,
                  (now - (s.recognizedAt ?? s.buzz.at)) / 1000,
                ).toFixed(1)}
                s since {s.recognizedAt !== null ? "recognition" : "buzz"}
              </span>
            )}
          </>
        )}
        {judging && !q.bonus && !s.alerts.length && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => send({ action: "rule", verdict: "blurt" })}
          >
            Blurt
          </Button>
        )}
      </div>
    </div>
  );
}

function Review(props: RoomProps) {
  const { view: s, send, me, busy } = props;
  const q = s.solution;
  const host = me.id === s.host;
  const [note, setNote] = useState("");
  const [details, setDetails] = useState(false);
  const myRuling = s.rulings.find((r) => r.id === me.id);
  const canChallenge =
    me.seat !== "watch" &&
    (s.denied[isTeam(me.seat) ? me.seat : me.id] ?? 0) < CHALLENGE_LIMIT;
  if (!q) return null;
  const action = {
    finish: "See results",
    bonus: "Start bonus",
    question: "Next question",
    halftime: "Halftime",
  }[s.upcoming];
  return (
    <div className="fade-in flex flex-col gap-6">
      <Question
        question={q}
        correct={q.answer}
        selection={myRuling?.response}
        buzzWord={myRuling?.point?.word}
      />
      <div className="flex flex-col gap-3">
        {s.rulings.map((r, i) => (
          <div
            key={r.id}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <RulingLine ruling={r} names={s.rules.names} bonus={q.bonus} />
            {host && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => send({ action: "correct", ruling: i })}
              >
                {r.correct ? "Mark incorrect" : "Accept answer"}
              </Button>
            )}
          </div>
        ))}
        {s.reason === "void" && <p>Question voided. No points awarded.</p>}
        {s.reason === "time" && !s.rulings.at(-1)?.timeout && (
          <p>Time’s up. No buzz.</p>
        )}
      </div>
      <div className="flex flex-col items-start gap-2">
        {!q.choices.length && (
          <div className="font-medium">
            <MathText text={answerText(q)} />
          </div>
        )}
        <DetailsToggle open={details} toggle={() => setDetails(!details)} />
        {details && (
          <>
            <BuzzReview
              question={q}
              point={myRuling?.point}
              canListen={!s.paused}
            />
            <Solution question={q} hideKey>
              <BookmarkButton question={q} />
            </Solution>
          </>
        )}
      </div>
      {s.replacementFor && s.upcoming === "question" && (
        <p className="quiet">
          The next toss-up goes to {s.rules.names[s.replacementFor]}.
        </p>
      )}
      {s.challenge && (
        <div
          className="bg-muted/60 flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
          role="status"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span>{s.challenge.name} challenged this ruling.</span>
            {s.challenge.note ? (
              <p className="wrap-anywhere">{s.challenge.note}</p>
            ) : (
              s.challenge.id === me.id && (
                <form
                  className="flex gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (note.trim()) await send({ action: "explain", note });
                  }}
                >
                  <Input
                    value={note}
                    maxLength={240}
                    onChange={(e) => setNote(e.target.value)}
                    aria-label="Challenge details"
                    placeholder="Explain your challenge…"
                  />
                  <Button
                    size="icon"
                    aria-label="Send explanation"
                    disabled={busy || !note.trim()}
                  >
                    <SendHorizontal />
                  </Button>
                </form>
              )
            )}
          </div>
          {host && (
            <Button
              variant="outline"
              onClick={() => send({ action: "dismiss" })}
            >
              Keep ruling
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {!host &&
            me.seat !== "watch" &&
            !s.challenge &&
            s.reason !== "void" &&
            (canChallenge ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => send({ action: "challenge" })}
              >
                <Flag data-icon="inline-start" />
                Challenge
              </Button>
            ) : (
              <span className="quiet">No challenges left</span>
            ))}
        </div>
        {host ? (
          <Button
            size="lg"
            disabled={busy || !!s.challenge}
            onClick={() => send({ action: "next" })}
          >
            {action}
            <ArrowRight data-icon="inline-end" />
          </Button>
        ) : (
          <p className="quiet">
            {s.upcoming === "bonus" ? "Bonus up next" : "Waiting for the host"}
          </p>
        )}
      </div>
    </div>
  );
}

function publicPrompt(s: View, question: PromptData, now: number) {
  if (
    s.rules.moderated ||
    readingMode(s.rules) !== "words" ||
    (s.readEnd !== null && (s.buzz?.at ?? now) >= s.readEnd)
  )
    return question;
  const elapsed = (s.buzz?.at ?? now) - s.started;
  return readThrough(
    question,
    Math.floor((elapsed * readingSpeed(s.rules)) / 60000) + 1,
  );
}

export function Turn(props: RoomProps) {
  const { view: s, now, me, send, busy } = props;
  const [response, setResponse] = useState("");
  const q = s.prompt;
  const reader = isReader(s, me.id);
  const preparing = needsRecording(s);
  const started = !preparing && now >= s.started;
  const buzzing = canBuzz(s, me);
  const answering = started && canAnswer(s, me, now);
  const individual = s.rules.competition === "individual";
  const captainId = s.bonusPlayer ?? (s.target && s.captains[s.target]);
  const captain = s.members.find((p) => p.id === captainId);
  const eligible = s.target && me.seat === s.target;
  const reading = s.readEnd === null || now < s.readEnd;
  const late = s.deadline !== null && now >= s.deadline;
  const inactive = busy || !started || late;
  const submit = () => {
    if (response.trim() && !inactive && answering)
      void send({ action: "submit", response });
  };
  const buzz = () => {
    if (buzzing && !inactive) void send({ action: "buzz" });
  };
  useKeys((event) => {
    if (event.key === " " && buzzing) {
      event.preventDefault();
      buzz();
    }
    if (
      event.key === "Enter" &&
      s.phase === "review" &&
      !s.challenge &&
      s.host === me.id &&
      !s.paused
    ) {
      event.preventDefault();
      void send({ action: "next" });
    }
  });

  if (s.paused)
    return (
      <div className="flex flex-col items-center gap-3 py-12">
        <h1 className="page-title">Match paused</h1>
        {s.host === me.id ? (
          <Button disabled={busy} onClick={() => send({ action: "resume" })}>
            Resume play
          </Button>
        ) : (
          <p className="quiet">Waiting for the host to resume.</p>
        )}
      </div>
    );
  if (s.phase === "halftime")
    return (
      <div className="flex flex-col items-center gap-3 py-12">
        <h1 className="page-title">Halftime</h1>
        <Clock ms={s.started + 120000 - now} label="Break" />
        <p className="quiet">
          Make substitutions in the roster before starting the second half.
        </p>
        {s.host === me.id && (
          <Button onClick={() => send({ action: "next" })}>
            Start second half
          </Button>
        )}
      </div>
    );
  if (s.phase === "review") return <Review {...props} />;
  if (!q) return null;
  const audioStatus = preparing
    ? "Preparing audio…"
    : !started
      ? "Get ready…"
      : s.buzz
        ? answering
          ? "What’s your answer?"
          : "Waiting for the answer…"
        : reading
          ? s.repeat
            ? "Repeating the full bonus…"
            : "Listen to the question…"
          : q.bonus
            ? answering
              ? "What’s your answer?"
              : "Waiting for the answer…"
            : buzzing
              ? "Buzz in when ready."
              : "Waiting for a buzz…";
  const shown = audioRoom(s)
    ? audioPrompt(q, audioStatus, answering)
    : started
      ? publicPrompt(s, q, now)
      : readThrough(q, 0);
  const label = !started
    ? q.bonus
      ? "Bonus"
      : "Toss-up"
    : s.buzz
      ? s.buzz.id === me.id
        ? "Your buzz"
        : `${s.buzz.name} buzzed in`
      : q.bonus && individual
        ? `Bonus · ${captain?.name ?? "Winner"} answers`
        : q.bonus
          ? `${s.target ? s.rules.names[s.target] : ""} bonus · ${captain ? captain.name : "Captain"} answers`
          : s.target
            ? `Rebound · ${s.rules.names[s.target]}`
            : reading
              ? "Reading"
              : "Buzzer open";

  return (
    <div
      className={cn(
        "flex flex-col gap-8",
        buzzing && !s.rules.moderated && "min-h-[min(58dvh,30rem)]",
      )}
    >
      {!!s.rulings.length && (
        <div className="flex max-h-24 flex-col gap-2 overflow-y-auto">
          {s.rulings.map((r) => (
            <RulingLine
              key={r.id}
              names={s.rules.names}
              ruling={r}
              bonus={false}
            />
          ))}
        </div>
      )}
      <div className="flex items-center justify-between gap-2" role="status">
        <span className="font-medium">
          {label}
          {s.buzz?.early && " · Interruption"}
        </span>
        {s.deadline !== null && (s.buzz !== null || !reading) && (
          <Clock ms={s.deadline - now} label="Answer clock" />
        )}
      </div>
      {s.rules.moderated && !reader ? (
        <div className="flex flex-col gap-2">
          <p className="quiet">
            {topics[q.topic]} · {q.bonus ? "Bonus" : "Toss-up"} ·{" "}
            {q.type === "shortAnswer" ? "Short answer" : "Multiple choice"}
          </p>
          <h1 className="page-title">
            {s.buzz?.id === me.id
              ? waitingForRecognition(s)
                ? "Wait for recognition."
                : "Give your answer aloud."
              : q.bonus && captain?.id === me.id
                ? individual
                  ? "Give your answer aloud."
                  : "Confer, then answer aloud."
                : "Listen to the moderator."}
          </h1>
        </div>
      ) : (
        <Question
          question={shown}
          selection={response}
          dictation={
            answering ? (
              <Dictate
                question={shown}
                onText={setResponse}
                interrupted={s.buzz?.early}
                disabled={inactive}
              />
            ) : undefined
          }
          onSelect={answering ? setResponse : undefined}
          onSubmit={submit}
          focus={answering}
          interrupted={s.buzz?.early}
        />
      )}
      {reader ? (
        <ReaderPanel {...props} />
      ) : buzzing ? (
        <div className="bg-background sticky bottom-0 mt-auto flex flex-wrap items-center justify-between gap-x-3 py-3">
          <span className="quiet">
            {started &&
            reading &&
            s.rules.interrupts &&
            !(individual && s.tieBreak)
              ? individual
                ? "Wrong interruption · −4 pts"
                : "Wrong interruption · +4 to the other team"
              : null}
          </span>
          <Buzzer buzz={buzz} disabled={inactive} />
        </div>
      ) : answering ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {canRepeat(s, me, now) ? (
            <RepeatBonus
              onRepeat={() => {
                enableReading();
                void send({ action: "repeat" });
              }}
              disabled={inactive}
            />
          ) : (
            <span className="quiet">
              {q.bonus && !individual && "Submit your team’s final answer."}
            </span>
          )}
          <Button
            size="lg"
            disabled={!response.trim() || inactive}
            onClick={submit}
          >
            Submit answer <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      ) : (
        <p className={cn("quiet", eligible && "font-medium")}>
          {!started || (audioRoom(s) && !s.buzz && reading && q.bonus)
            ? null
            : me.seat === "watch"
              ? "Spectating"
              : s.buzz?.id === me.id
                ? waitingForRecognition(s)
                  ? "The moderator will call your name."
                  : "Wait for the moderator’s ruling."
                : s.buzz
                  ? "Buzzer locked."
                  : s.finalists.length && !s.finalists.includes(me.id)
                    ? "Watching the tiebreak."
                    : individual
                      ? s.lockedOut.includes(me.id)
                        ? "You’ve buzzed. Other players can still try."
                        : "Waiting for the answer."
                      : q.bonus && eligible
                        ? "Discuss with your captain."
                        : "Waiting for the other team."}
        </p>
      )}
      {q.bonus && eligible && <Discussion {...props} />}
    </div>
  );
}
