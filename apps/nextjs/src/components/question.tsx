"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import {
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ExternalLink,
  RotateCcw,
  Square,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@scibo/ui/button";

import type { AnswerProps } from "./answers";
import type { Question as Item } from "~/lib/questions";
import type { BuzzPoint } from "~/lib/reading";
import { markQuestion, useProfile } from "~/lib/profile";
import { answerText } from "~/lib/questions";
import { buzzToken } from "~/lib/reading";
import { enableReading, useReading, useVoiceFocus } from "~/lib/use-reading";
import { Answers } from "./answers";
import { ReportButton } from "./practice/report";
import { MathText, Prompt } from "./prompt";

export function Question({
  tools,
  dictation,
  ...props
}: AnswerProps & { tools?: ReactNode }) {
  const field = props.question.type === "shortAnswer" || props.interrupted;
  const mic = !field && dictation;
  return (
    <div className="flex flex-col gap-7 sm:gap-12">
      <Prompt
        question={props.question}
        tools={
          mic ? (
            <>
              {tools}
              {mic}
            </>
          ) : (
            tools
          )
        }
        buzzWord={props.buzzWord}
      />
      <Answers {...props} dictation={field && dictation} />
    </div>
  );
}

export function BookmarkButton({ question }: { question: Item }) {
  const { profile } = useProfile();
  const saved = profile?.saved.some((q) => q.id === question.id);
  const title = saved ? "Remove bookmark" : "Save question";
  return (
    <button
      className="icon-action sm:size-8"
      title={title}
      aria-label={title}
      disabled={!profile}
      aria-pressed={!!saved}
      onClick={() => {
        const added = markQuestion("saved", question);
        toast(added ? "Question saved" : "Bookmark removed");
      }}
    >
      {saved ? (
        <BookmarkCheck size={15} className="text-foreground" />
      ) : (
        <Bookmark size={15} />
      )}
    </button>
  );
}

export function RepeatBonus({
  onRepeat,
  disabled,
}: {
  onRepeat: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      variant="outline"
      disabled={disabled}
      onClick={onRepeat}
      title="Read the entire bonus again and keep the remaining answer time"
    >
      <RotateCcw data-icon="inline-start" />
      Repeat bonus
    </Button>
  );
}

export function Listen({
  question,
  speed = 180,
  disabled,
  onComplete,
  autoPlay = false,
  sample = false,
  stopAtMs,
}: {
  question: Pick<Item, "id">;
  speed?: number;
  disabled?: boolean;
  onComplete?: () => void;
  autoPlay?: boolean;
  sample?: boolean;
  stopAtMs?: number;
}) {
  const [reading, setReading] = useState(autoPlay);
  useVoiceFocus(reading, () => setReading(false));
  const audio = useReading({
    request: reading ? { id: question.id, speed } : null,
    paused: disabled,
    stopAtMs,
    onEnd() {
      setReading(false);
      onComplete?.();
    },
  });
  function play() {
    if (audio.problem) return audio.retry();
    if (!reading) enableReading();
    setReading(!reading);
  }
  const title = audio.problem
    ? "Retry audio"
    : reading
      ? audio.playing
        ? "Stop reading"
        : "Preparing audio…"
      : sample
        ? "Test audio"
        : stopAtMs
          ? "Hear up to buzz"
          : "Read aloud";
  const Icon = reading && !audio.problem ? Square : Volume2;
  if (onComplete || sample || stopAtMs) {
    return (
      <Button
        className={sample ? "px-1.5" : undefined}
        variant={sample || stopAtMs ? "ghost" : "outline"}
        size={sample || stopAtMs ? "sm" : "default"}
        onClick={play}
        disabled={disabled && !reading}
        title={reading && !audio.problem ? "Stop reading" : title}
      >
        <Icon data-icon="inline-start" />{" "}
        {sample && reading && !audio.problem
          ? audio.playing
            ? "Stop"
            : "Loading…"
          : title}
      </Button>
    );
  }
  return (
    <button
      onClick={play}
      disabled={disabled}
      className="icon-action sm:size-8"
      aria-label={title}
      title={title}
    >
      <Icon size={14} />
    </button>
  );
}

export function BuzzReview({
  question,
  point,
  name,
  canListen = true,
}: {
  question: Item;
  point?: BuzzPoint;
  name?: string;
  canListen?: boolean;
}) {
  if (!point || question.bonus) return null;
  const token = point.word && buzzToken(question, point.word);
  return (
    <div
      className="quiet flex flex-wrap items-center gap-x-3 gap-y-1"
      data-buzz-review=""
    >
      <span className="min-w-0 wrap-anywhere">
        {name ?? "You"} buzzed at {(point.ms / 1000).toFixed(1)}s
        {token ? (
          <>
            {" "}
            on “<MathText text={token} />”
          </>
        ) : null}
      </span>
      {canListen && !!point.speed && point.ms > 0 && (
        <Listen question={question} speed={point.speed} stopAtMs={point.ms} />
      )}
    </div>
  );
}

export function DetailsToggle({
  open,
  toggle,
}: {
  open: boolean;
  toggle: () => void;
}) {
  return (
    <button
      type="button"
      className="text-action min-h-8"
      aria-expanded={open}
      onClick={toggle}
    >
      Details{" "}
      <ChevronDown size={14} className={open ? "rotate-180" : undefined} />
    </button>
  );
}

export function Solution({
  question,
  children,
  hideReport,
  hideKey,
}: {
  hideKey?: boolean;
  question: Item;
  hideReport?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 text-sm leading-relaxed sm:text-base">
      {!hideKey && (
        <div className="font-medium">
          <MathText text={answerText(question)} />
        </div>
      )}
      {question.explanation && (
        <p className="text-muted-foreground">
          <MathText text={question.explanation} />
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 empty:hidden">
        {question.source && (
          <a
            href={question.source}
            target="_blank"
            rel="noopener noreferrer"
            className="text-action"
          >
            Original question <ExternalLink size={13} />
          </a>
        )}
        {children}
        {!hideReport && <ReportButton question={question} />}
      </div>
    </div>
  );
}
