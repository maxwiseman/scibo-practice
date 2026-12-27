"use client";

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";

import { Button } from "@scibo/ui/button";
import { Field, FieldLabel } from "@scibo/ui/field";
import { NativeSelect, NativeSelectOption } from "@scibo/ui/native-select";

import type { Format, Kind, Topic } from "~/lib/questions";
import type { ReadingMode } from "~/lib/reading";
import { allTopics, topics } from "~/lib/questions";

export interface ProgressFilters {
  period: string;
  mode: string;
  topic: Topic | "all";
  format: Format;
  kind: Kind;
  presentation: ReadingMode | "all";
}

export const allScores: ProgressFilters = {
  period: "0",
  mode: "all",
  topic: "all",
  format: "both",
  kind: "both",
  presentation: "all",
};

const filters: {
  key: keyof ProgressFilters;
  label: string;
  options: Record<string, string>;
}[] = [
  {
    key: "mode",
    label: "Mode",
    options: {
      all: "All modes",
      solo: "Solo",
      multiplayer: "Multiplayer",
      teams: "Teams",
      individual: "Free-for-all",
    },
  },
  {
    key: "topic",
    label: "Topic",
    options: {
      all: "All topics",
      ...Object.fromEntries(allTopics.map((t) => [t, topics[t]])),
    },
  },
  {
    key: "format",
    label: "Answer format",
    options: {
      both: "All formats",
      multipleChoice: "Multiple choice",
      shortAnswer: "Short answer",
    },
  },
  {
    key: "kind",
    label: "Question type",
    options: { both: "All types", tossup: "Toss-ups", bonus: "Bonuses" },
  },
  {
    key: "presentation",
    label: "Reading mode",
    options: {
      all: "All reading modes",
      instant: "Instant",
      words: "Word by word",
      audio: "Audio only",
    },
  },
];

export function ScoreFilters({
  values,
  change,
}: {
  values: ProgressFilters;
  change: (v: ProgressFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const active = filters.filter((f) => values[f.key] !== allScores[f.key]);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label="Time period"
          value={values.period}
          onChange={(e) => change({ ...values, period: e.target.value })}
        >
          <NativeSelectOption value="0">All time</NativeSelectOption>
          <NativeSelectOption value="7">Last 7 days</NativeSelectOption>
          <NativeSelectOption value="30">Last 30 days</NativeSelectOption>
        </NativeSelect>
        <Button
          variant="outline"
          aria-expanded={open}
          aria-controls="score-filters"
          onClick={() => setOpen(!open)}
        >
          <SlidersHorizontal data-icon="inline-start" />
          Filters{active.length > 0 && ` (${active.length})`}
        </Button>
        {!!active.length && (
          <button
            className="text-action px-2"
            onClick={() => change({ ...allScores, period: values.period })}
          >
            Clear
          </button>
        )}
      </div>
      <div id="score-filters" hidden={!open}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {filters.map(({ key, label, options }) => (
            <Field key={key}>
              <FieldLabel htmlFor={"scores-" + key}>{label}</FieldLabel>
              <NativeSelect
                id={"scores-" + key}
                className="w-full"
                value={values[key]}
                onChange={(e) => change({ ...values, [key]: e.target.value })}
              >
                {Object.entries(options).map(([value, name]) => (
                  <NativeSelectOption value={value} key={value}>
                    {name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          ))}
        </div>
      </div>
      {!open && active.length > 0 && (
        <p className="quiet">
          {active.map((f) => f.options[values[f.key]]).join(" · ")}
        </p>
      )}
    </div>
  );
}
