"use client";

import { useEffect, useState } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";

import { Button } from "@scibo/ui/button";
import { Field, FieldDescription, FieldLabel } from "@scibo/ui/field";
import { NativeSelect, NativeSelectOption } from "@scibo/ui/native-select";

import type { Profile, Settings } from "~/lib/progress";
import type { Filters } from "~/lib/questions";
import type { Selection } from "~/lib/solo";
import {
  defaultSettings,
  focusTopic,
  modeLabels,
  relevantHistory,
} from "~/lib/progress";
import { isRound, topics } from "~/lib/questions";
import { loadPool, poolRequest, selectPool } from "~/lib/solo";
import { Dialog, SwitchGroup, TopicPicker } from "../controls";
import { ReadingOptions } from "../reading-settings";
import { PacketPicker } from "./packet-picker";
import {
  practiceSummary,
  questionSummary,
  readingSummary,
  SavedPresets,
  SavePreset,
  SetupSection,
  useSections,
} from "./setup";

export function QuestionFilters({
  settings,
  change,
  solo,
}: {
  settings: Filters;
  change: (patch: Partial<Filters>) => void;
  solo?: {
    paired?: boolean;
    type: (type: Settings["kind"] | "paired") => void;
  };
}) {
  return (
    <>
      <TopicPicker
        value={settings.topics}
        onChange={(topics) => change({ topics })}
      />
      {solo && (
        <Field>
          <FieldLabel>Question type</FieldLabel>
          <SwitchGroup
            label="Question type"
            value={solo.paired ? "paired" : settings.kind}
            options={[
              ["both", "Mixed"],
              ["tossup", "Toss-ups"],
              ["bonus", "Bonuses"],
              ["paired", "Scrimmage"],
            ]}
            onChange={solo.type}
          />
          {solo.paired && (
            <FieldDescription>
              Win a 4-point toss-up to earn its 10-point bonus. Answer format
              applies to toss-ups.
            </FieldDescription>
          )}
        </Field>
      )}
      <Field>
        <FieldLabel>Answer format</FieldLabel>
        <SwitchGroup
          label="Answer format"
          options={[
            ["both", "Both"],
            ["multipleChoice", "Multiple choice"],
            ["shortAnswer", "Short answer"],
          ]}
          value={settings.format}
          onChange={(format) => change({ format })}
        />
      </Field>
      <PacketPicker
        packet={settings.packet}
        select={(packet) => change({ packet })}
      />
    </>
  );
}

function usePreview(settings: Settings, profile: Profile) {
  const body = poolRequest(settings, profile.hidden);
  const [preview, setPreview] = useState<{
    body: string;
    selection: Selection;
  }>();
  useEffect(() => {
    if (!body || preview?.body === body) return;
    const controller = new AbortController();
    const delay = setTimeout(() => {
      void loadPool(body, controller.signal)
        .then((selection) => {
          if (!controller.signal.aborted) setPreview({ body, selection });
        })
        .catch(() => {
          /* Start practice retries with full error handling. */
        });
    }, 250);
    return () => {
      clearTimeout(delay);
      controller.abort();
    };
  }, [body, preview?.body]);
  if (!body) return selectPool({ pool: [], starter: false }, settings, profile);
  if (preview?.body === body)
    return selectPool(preview.selection, settings, profile);
}

export function SettingsDialog({
  initial,
  close,
  start,
  profile,
  inProgress,
}: {
  initial: Settings;
  close: () => void;
  start: (s: Settings, selection?: Selection) => void;
  profile: Profile;
  inProgress: boolean;
}) {
  const [settings, set] = useState(initial);
  const { active: open, section, collapse } = useSections();
  const change = (patch: Partial<Settings>) =>
    set((prev) => {
      const next = { ...prev, ...patch };
      if ("packet" in patch) {
        if (
          isRound(patch.packet) &&
          (prev.mode === "adaptive" || prev.mode === "shuffle")
        )
          next.mode = "ordered";
        if (!isRound(patch.packet) && prev.mode === "ordered")
          next.mode = "adaptive";
        if (isRound(patch.packet)) next.length = 50;
      }
      return next;
    });
  const preview = usePreview(settings, profile);
  const library = settings.mode === "saved" || settings.mode === "missed";
  const ordered = isRound(settings.packet);
  const focus =
    open === "Practice" && settings.mode === "adaptive"
      ? focusTopic(relevantHistory(profile, settings))
      : undefined;
  const info = {
    adaptive:
      settings.topics.length === 1
        ? "Mix fresh questions with spaced reviews of past misses."
        : focus
          ? `More ${topics[focus.topic]} questions based on recent answers. Other topics stay in rotation.`
          : "Practice weaker topics and revisit past misses.",
    ordered: "Follow the original packet order.",
    shuffle: "Draw questions at random from your selection.",
    missed: "Retry misses until you get them right.",
    saved: "Practice questions you’ve bookmarked.",
  };
  const size = preview?.pool.length;
  const bonuses = settings.kind !== "tossup" || !!settings.paired;
  const tossups = settings.kind !== "bonus";
  const unit = settings.paired ? "toss-up" : "question";
  const noun = unit + (size === 1 ? "" : "s");
  const disabled = !settings.topics.length || size === 0;
  return (
    <Dialog
      title="Practice settings"
      close={close}
      wide
      footer={
        <div className="-mx-4 -mb-4 flex flex-col gap-3 border-t p-4">
          <div aria-live="polite" className="quiet empty:hidden">
            {size === 0
              ? library
                ? settings.mode === "missed"
                  ? "No misses match this selection."
                  : "No bookmarks match this selection."
                : settings.paired
                  ? "No paired questions match. Try other topics or formats."
                  : "No questions match. Try other topics or formats."
              : size !== undefined && (library || size < settings.length)
                ? `${size} matching ${noun}${!library && preview?.starter ? " in the starter set" : ""}.`
                : inProgress
                  ? "Previous answers stay in Progress."
                  : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Reset filters"
                title="Reset filters"
                onClick={() => set(defaultSettings)}
              >
                <RotateCcw />
              </Button>
              <SavePreset draft={{ type: "practice", settings }} />
            </div>
            <Button
              size="lg"
              disabled={disabled}
              onClick={() => start(settings, preview)}
            >
              Start practice{" "}
              <ArrowRight
                className="max-[360px]:hidden"
                data-icon="inline-end"
              />
            </Button>
          </div>
        </div>
      }
    >
      <SavedPresets
        type="practice"
        settings={settings}
        start={(s) => start(s)}
        load={(s) => {
          set(s);
          collapse();
        }}
      />
      <div className="divide-y">
        <SetupSection
          {...section("Questions")}
          summary={questionSummary(settings)}
        >
          <QuestionFilters
            settings={settings}
            change={change}
            solo={{
              paired: settings.paired,
              type: (v) => {
                if (v === "paired") {
                  change({
                    kind: "tossup",
                    paired: true,
                    clock: "buzzer",
                    mode: library
                      ? ordered
                        ? "ordered"
                        : "adaptive"
                      : settings.mode,
                  });
                } else change({ kind: v, paired: false });
              },
            }}
          />
        </SetupSection>
        <SetupSection
          {...section("Practice")}
          summary={practiceSummary(settings)}
        >
          <Field>
            <FieldLabel>Practice mode</FieldLabel>
            <SwitchGroup
              label="Practice mode"
              value={settings.mode}
              options={[
                ["adaptive", modeLabels.adaptive],
                ordered
                  ? ["ordered", modeLabels.ordered]
                  : ["shuffle", modeLabels.shuffle],
                ["missed", modeLabels.missed],
                ["saved", modeLabels.saved],
              ]}
              onChange={(mode) =>
                change(
                  (mode === "saved" || mode === "missed") && settings.paired
                    ? { mode, paired: false, kind: "both" }
                    : { mode },
                )
              }
            />
            <FieldDescription>{info[settings.mode]}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Pace</FieldLabel>
            <SwitchGroup
              label="Pace"
              value={settings.clock}
              options={[
                ["untimed", "Untimed"],
                ["timed", "Timed"],
                ["buzzer", "Buzzer"],
              ]}
              onChange={(clock) => change({ clock })}
            />
            {settings.clock === "buzzer" && (
              <FieldDescription>
                {tossups &&
                  "Buzz during the reading or up to 5 seconds later. You get 10 seconds to answer. "}
                {bonuses && "Bonuses get 20 seconds after reading."}
              </FieldDescription>
            )}
            {settings.clock === "timed" && (
              <FieldDescription>
                {tossups && "Toss-ups get 15 seconds after reading. "}
                {bonuses && "Bonuses get 30 seconds after reading."}
              </FieldDescription>
            )}
          </Field>
          <Field orientation="horizontal">
            <FieldLabel htmlFor="set-length">
              {settings.paired ? "Toss-ups" : "Questions"}
            </FieldLabel>
            <NativeSelect
              id="set-length"
              value={settings.length}
              onChange={(e) => change({ length: Number(e.target.value) })}
            >
              {[5, 10, 15, 20, 25, 50].map((n) => (
                <NativeSelectOption key={n} value={n}>
                  {n}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </SetupSection>
        <SetupSection
          {...section("Reading")}
          summary={readingSummary(settings)}
        >
          <ReadingOptions
            settings={settings}
            change={change}
            bonuses={bonuses}
          />
        </SetupSection>
      </div>
    </Dialog>
  );
}
