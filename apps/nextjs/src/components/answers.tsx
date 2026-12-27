"use client";

import type { ReactNode } from "react";
import { Check, X } from "lucide-react";

import { cn } from "@scibo/ui";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@scibo/ui/input-group";

import type { PromptData } from "~/lib/questions";
import { words } from "~/lib/questions";
import { useKeys } from "./controls";
import { ReviewText } from "./prompt";

export interface AnswerProps {
  question: PromptData;
  selection?: string;
  onSelect?: (val: string) => void;
  onSubmit?: () => void;
  correct?: string;
  focus?: boolean;
  dictation?: ReactNode;
  interrupted?: boolean;
  buzzWord?: number;
}

export function Answers({
  question,
  selection = "",
  onSelect,
  onSubmit,
  correct,
  focus,
  dictation,
  interrupted,
  buzzWord,
}: AnswerProps) {
  const interactive = !!onSelect && !correct;
  useKeys((event) => {
    if (!interactive || question.type !== "multipleChoice") return;
    const selected = ["W", "X", "Y", "Z"].find(
      (letter, index) =>
        event.key.toUpperCase() === letter || event.key === String(index + 1),
    );
    if (selected) {
      event.preventDefault();
      onSelect(selected);
    } else if (event.key === "Enter" && selection) {
      event.preventDefault();
      onSubmit?.();
    }
  });

  const short = question.type === "shortAnswer";
  const input = interactive && (short || interrupted) && (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (selection.trim()) onSubmit?.();
      }}
    >
      <InputGroup className="h-12 sm:h-14">
        <InputGroupInput
          autoFocus={focus}
          value={selection}
          onChange={(e) => onSelect(e.target.value)}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={400}
          className="h-full px-4 md:text-lg"
          aria-label="Your answer"
          placeholder={
            short ? "Type your answer…" : "W, X, Y, Z or the exact choice…"
          }
        />
        {dictation && (
          <InputGroupAddon align="inline-end" className="pr-3">
            {dictation}
          </InputGroupAddon>
        )}
      </InputGroup>
    </form>
  );
  // On an interruption the player may name a choice before it was read.
  // Show only the text already heard, plus a field for a verbal answer.
  const choices = question.choices;
  if (short || !choices.length) return input;
  const lettersOnly = choices.length === 4 && choices.every((c) => !c.answer);
  return (
    <>
      <div
        role="group"
        aria-label="Answer choices"
        className={cn(
          "grid w-full",
          lettersOnly
            ? "grid-cols-4 gap-3"
            : "grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2 md:gap-y-8",
        )}
      >
        {choices.map(({ letter, answer }, index) => {
          const offset = buzzWord
            ? buzzWord -
              words(question.prompt).length -
              1 -
              choices
                .slice(0, index)
                .reduce((n, c) => n + 1 + words(c.answer).length, 0)
            : undefined;
          const active = letter === selection.trim().toUpperCase();
          const right = letter === correct;
          const wrong = active && correct && !right;
          return (
            <button
              key={letter}
              data-choice=""
              type="button"
              disabled={!interactive}
              aria-pressed={active}
              onClick={() => onSelect?.(letter)}
              className="group flex min-h-10 min-w-0 items-start gap-4 rounded-md text-left disabled:cursor-default sm:gap-6"
            >
              <span
                className={cn(
                  "border-input bg-background text-muted-foreground grid size-10 shrink-0 place-items-center rounded-md border font-semibold shadow-xs transition-colors",
                  lettersOnly && "h-12 w-full text-lg",
                  interactive &&
                    !active &&
                    "group-hover:bg-muted group-hover:text-foreground",
                  active &&
                    !correct &&
                    "border-primary bg-primary text-primary-foreground",
                  right && "text-success border-success/40 bg-success/10",
                  wrong &&
                    "text-destructive border-destructive/40 bg-destructive/10",
                )}
              >
                {offset === 0 ? (
                  <mark
                    data-buzz-word=""
                    title="Buzzed here"
                    className="bg-primary/15 text-inherit underline underline-offset-4"
                  >
                    {letter}
                  </mark>
                ) : (
                  letter
                )}
              </span>
              {!lettersOnly && (
                <span
                  className={cn(
                    "text-muted-foreground min-w-0 pt-2 text-base transition-colors",
                    interactive && "group-hover:text-foreground",
                    (active || right) && "text-foreground font-medium",
                    right && "text-success",
                    wrong && "text-destructive",
                  )}
                >
                  <ReviewText text={answer} word={offset} />
                  {right && (
                    <Check
                      className="ml-2 inline"
                      size={16}
                      aria-label="Correct answer"
                    />
                  )}
                  {wrong && (
                    <X
                      className="ml-2 inline"
                      size={16}
                      aria-label="Incorrect answer"
                    />
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {input}
    </>
  );
}
