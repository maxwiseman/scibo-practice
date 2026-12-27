"use client";

import { Field, FieldDescription, FieldLabel } from "@scibo/ui/field";
import { NativeSelect, NativeSelectOption } from "@scibo/ui/native-select";

import type { ReadingSettings } from "~/lib/reading";
import { readingMode, readingSpeed, voiceRate } from "~/lib/reading";
import { SwitchGroup } from "./controls";
import { Listen } from "./question";

export function ReadingOptions({
  settings,
  change,
  moderated = false,
  multiplayer = false,
  bonuses = true,
}: {
  settings: ReadingSettings;
  change: (patch: Partial<ReadingSettings>) => void;
  moderated?: boolean;
  multiplayer?: boolean;
  bonuses?: boolean;
}) {
  const mode = readingMode(settings);
  const speed = readingSpeed(settings);
  const speedLabel = moderated ? "Voice speed" : "Reading speed";
  return (
    <Field>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-1">
        <FieldLabel>{moderated ? speedLabel : "Reading mode"}</FieldLabel>
        {(moderated || mode !== "instant") && (
          <div className="ml-auto flex items-center gap-1">
            {(moderated || mode === "audio") && (
              <Listen
                key={speed}
                question={{ id: "sample" }}
                speed={speed}
                sample
              />
            )}
            <NativeSelect
              className="min-w-20"
              aria-label={speedLabel}
              value={speed}
              size="sm"
              onChange={(event) =>
                change({ speed: Number(event.target.value) })
              }
            >
              {[120, 150, 180, 210, 240, 300].map((n) => (
                <NativeSelectOption key={n} value={n}>
                  {moderated || mode === "audio"
                    ? `${voiceRate(n)}×`
                    : `${n} wpm`}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>
      {!moderated && (
        <SwitchGroup
          label="Reading mode"
          value={mode}
          options={[
            ["instant", "Instant"],
            ["words", "Word by word"],
            ["audio", "Audio only"],
          ]}
          onChange={(reading) => change({ reading, speed })}
        />
      )}
      {mode === "audio" && !moderated && (
        <FieldDescription>
          {multiplayer ? "Everyone hears the same reading. " : ""}
          The question and choices stay hidden until review.
          {bonuses && " Bonuses can be replayed in full."}
        </FieldDescription>
      )}
    </Field>
  );
}
