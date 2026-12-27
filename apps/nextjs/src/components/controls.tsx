"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { cn } from "@scibo/ui";
import {
  DialogContent,
  DialogHeader,
  DialogTitle,
  Dialog as Root,
} from "@scibo/ui/dialog";
import { Field, FieldLabel } from "@scibo/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@scibo/ui/toggle-group";

import type { Topic } from "~/lib/questions";
import { allTopics, topics } from "~/lib/questions";
import { Orb } from "./orb";

export function Loading({ label = "Loading questions…" }: { label?: string }) {
  return (
    <div
      role="status"
      className="text-muted-foreground m-auto flex flex-col items-center gap-8 py-16 text-sm"
    >
      <Orb className="scale-90 dark:invert" aria-hidden="true" />
      {label}
    </div>
  );
}

export function Dialog({
  title,
  children,
  close,
  wide,
  footer,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  footer?: ReactNode;
}) {
  return (
    <Root
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className={cn(
          "max-h-[92dvh] overflow-y-auto",
          footer && "grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden",
          wide && "sm:max-w-xl",
        )}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {footer ? (
          <div className="-mx-4 flex flex-col gap-4 overflow-y-auto overscroll-contain px-4">
            {children}
          </div>
        ) : (
          children
        )}
        {footer}
      </DialogContent>
    </Root>
  );
}

export function SwitchGroup<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      value={String(value)}
      spacing={options.length === 4 ? 1 : 0}
      onValueChange={(val) => {
        const option = options.find(([v]) => String(v) === val);
        if (option) onChange(option[0]);
      }}
      aria-label={label}
      className={cn(
        "w-full items-stretch",
        options.length === 4 && "max-[400px]:grid max-[400px]:grid-cols-2",
      )}
    >
      {options.map(([v, text]) => (
        <ToggleGroupItem
          key={v}
          value={String(v)}
          className="data-[state=on]:bg-foreground/10 h-auto min-h-9 flex-auto shrink py-1.5 whitespace-normal data-[state=on]:font-semibold"
        >
          {text}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function TopicPicker({
  value,
  onChange,
}: {
  value: Topic[];
  onChange: (topics: Topic[]) => void;
}) {
  const all = value.length === allTopics.length;
  return (
    <Field>
      <FieldLabel>Topics</FieldLabel>
      <ToggleGroup
        aria-label="Topics"
        type="multiple"
        variant="outline"
        value={all ? ["all"] : value}
        onValueChange={(selected) => {
          const chosen = allTopics.filter((t) => selected.includes(t));
          onChange(
            !chosen.length || (!all && selected.includes("all"))
              ? allTopics
              : chosen,
          );
        }}
        className="w-full flex-wrap"
      >
        <ToggleGroupItem
          value="all"
          className="data-[state=on]:border-foreground min-h-9"
        >
          All topics
        </ToggleGroupItem>
        {allTopics.map((topic) => (
          <ToggleGroupItem
            key={topic}
            value={topic}
            className="data-[state=on]:border-foreground min-h-9"
          >
            {topics[topic]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Field>
  );
}

export function useKeys(onKey: (event: KeyboardEvent) => void) {
  useEffect(() => {
    function listener(event: KeyboardEvent) {
      if (
        event.repeat ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.isComposing ||
        document.querySelector(
          ":is([role=dialog],[role=menu],[role=alertdialog]):not([data-state=closed])",
        )
      )
        return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("input,textarea,select,[contenteditable=true]")
      )
        return;
      if (
        (event.key === "Enter" || event.key === " ") &&
        target instanceof Element &&
        target.closest("button:not([data-choice]),a,summary")
      )
        return;
      onKey(event);
    }
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [onKey]);
}

export function useNow(running: boolean, interval = 100, until = Infinity) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const start = Date.now();
    setNow(start);
    if (start >= until) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= until) clearInterval(timer);
    }, interval);
    return () => clearInterval(timer);
  }, [running, interval, until]);
  return now;
}

export function Clock({ ms, label }: { ms: number; label?: string }) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return (
    <span
      role="timer"
      aria-label={label}
      className={cn(
        "font-mono text-sm tabular-nums",
        seconds <= 5 && "text-destructive",
      )}
    >
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}
