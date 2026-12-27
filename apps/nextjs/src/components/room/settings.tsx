"use client";

import { useState } from "react";

import { Button } from "@scibo/ui/button";
import { Checkbox } from "@scibo/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@scibo/ui/field";
import { Input } from "@scibo/ui/input";
import { NativeSelect, NativeSelectOption } from "@scibo/ui/native-select";

import type { Rules } from "~/lib/room/types";
import { isRound } from "~/lib/questions";
import { forCompetition, teams, validRoomName } from "~/lib/room/types";
import { Dialog, SwitchGroup } from "../controls";
import { QuestionFilters } from "../practice/settings";
import {
  questionSummary,
  readingSummary,
  SavedPresets,
  SavePreset,
  SetupSection,
  useSections,
} from "../practice/setup";
import { ReadingOptions } from "../reading-settings";

function NumberSelect({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: number;
  options: [number, string][];
  change: (v: number) => void;
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <NativeSelect
        className="w-full"
        aria-label={label}
        value={value}
        onChange={(e) => change(Number(e.target.value))}
      >
        {options.map(([v, text]) => (
          <NativeSelectOption key={v} value={v}>
            {text}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  );
}

function seconds(list: number[]): [number, string][] {
  return list.map((n) => [n, `${n} sec`]);
}

export function RoomSettings({
  initial,
  save,
  close,
  busy,
}: {
  initial: Rules;
  save: (rules: Rules) => Promise<boolean>;
  close: () => void;
  busy: boolean;
}) {
  const [rules, set] = useState(initial);
  const { section, collapse } = useSections();
  const change = (patch: Partial<Rules>) =>
    set((prev) => ({
      ...prev,
      ...patch,
      ...(isRound(patch.packet) ? { count: 25 } : {}),
    }));
  const individual = rules.competition === "individual";
  const nameError =
    !validRoomName(rules.names.A) ||
    !validRoomName(rules.names.B) ||
    rules.names.A.trim().toLowerCase() === rules.names.B.trim().toLowerCase();

  return (
    <Dialog
      title="Room settings"
      close={close}
      wide
      footer={
        <div className="-mx-4 -mb-4 flex flex-wrap items-center justify-end gap-2 border-t p-4">
          <div className="mr-auto">
            <SavePreset
              draft={{ type: "room", settings: rules }}
              disabled={nameError || busy || !rules.topics.length}
            />
          </div>
          <Button
            disabled={busy || nameError || !rules.topics.length}
            onClick={async () => {
              if (await save(rules)) close();
            }}
          >
            Save settings
          </Button>
        </div>
      }
    >
      <SavedPresets
        type="room"
        settings={rules}
        disabled={nameError || busy}
        load={(next) => {
          set(next);
          collapse();
        }}
      />
      <div className="divide-y">
        <SetupSection
          {...section("Match")}
          summary={[
            individual ? "Free-for-all" : "Teams",
            rules.kind === "both"
              ? individual
                ? "Earn bonuses"
                : "Scrimmage"
              : rules.kind === "bonus"
                ? "Bonuses only"
                : "Toss-ups only",
            `${rules.count} ${rules.kind === "bonus" ? (rules.count === 1 ? "bonus" : "bonuses") : rules.count === 1 ? "toss-up" : "toss-ups"}`,
          ].join(" · ")}
        >
          <Field>
            <FieldLabel>Play as</FieldLabel>
            <SwitchGroup
              label="Competition"
              value={rules.competition ?? "teams"}
              options={[
                ["teams", "Teams"],
                ["individual", "Free-for-all"],
              ]}
              onChange={(competition) => {
                const changed = forCompetition(rules, competition);
                if (nameError) changed.names = { A: "Team A", B: "Team B" };
                set(changed);
              }}
            />
          </Field>
          <Field>
            <FieldLabel>Game</FieldLabel>
            <SwitchGroup
              label="Game"
              value={rules.kind}
              onChange={(kind) => change({ kind })}
              options={[
                ["both", individual ? "Earn bonuses" : "Scrimmage"],
                ["tossup", "Toss-ups only"],
                ["bonus", "Bonuses only"],
              ]}
            />
            <FieldDescription>
              {individual
                ? rules.kind === "both"
                  ? "The toss-up winner gets the paired bonus. Answer format filters toss-ups only."
                  : rules.kind === "bonus"
                    ? "Players take turns answering bonuses for 10 points."
                    : "Each player gets one buzz per question. A miss leaves the question open to everyone else."
                : rules.kind === "both"
                  ? "Correct toss-ups earn the paired bonus. Answer format filters toss-ups only."
                  : rules.kind === "bonus"
                    ? "Teams alternate bonuses. Only the captain submits the team’s answer."
                    : "Buzz against other players without playing bonuses."}
            </FieldDescription>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <NumberSelect
              label={rules.kind === "bonus" ? "Bonuses" : "Toss-ups"}
              value={rules.count}
              change={(count) => change({ count })}
              options={[1, 5, 10, 15, 20, 23, 25, 30].map((n) => [
                n,
                String(n),
              ])}
            />
            <NumberSelect
              label="Game clock"
              value={rules.halfMinutes}
              change={(halfMinutes) => change({ halfMinutes })}
              options={[
                [0, "No halves"],
                [8, "8 min halves"],
                [10, "10 min halves"],
              ]}
            />
          </div>
          {!individual && (
            <div className="grid grid-cols-2 gap-4">
              {teams.map((team) => (
                <Field key={team} data-invalid={nameError}>
                  <FieldLabel htmlFor={team}>Team {team}</FieldLabel>
                  <Input
                    id={team}
                    value={rules.names[team]}
                    maxLength={24}
                    aria-invalid={nameError}
                    onChange={(e) =>
                      change({
                        names: { ...rules.names, [team]: e.target.value },
                      })
                    }
                  />
                </Field>
              ))}
            </div>
          )}
        </SetupSection>
        <SetupSection
          {...section("Questions")}
          summary={questionSummary(rules, false)}
        >
          <QuestionFilters settings={rules} change={change} />
        </SetupSection>
        <SetupSection
          {...section("Reading")}
          summary={rules.moderated ? "Moderator" : readingSummary(rules)}
        >
          <Field>
            <FieldLabel>Host role</FieldLabel>
            <SwitchGroup
              label="Host role"
              value={rules.moderated ? "reader" : "play"}
              options={[
                ["play", "Play & host"],
                ["reader", "Moderate"],
              ]}
              onChange={(v) => change({ moderated: v === "reader" })}
            />
            <p className="quiet">
              {rules.moderated
                ? "Read aloud yourself or play the question on this device. Playback starts the clock when it finishes. You judge spoken answers."
                : "The app runs the reading, recognizes buzzes and checks answers. You can play too."}
            </p>
          </Field>
          {rules.moderated && rules.kind !== "bonus" && (
            <Field orientation="horizontal">
              <Checkbox
                id="check-blurts"
                checked={!!rules.blurtChecks}
                onCheckedChange={(v) => change({ blurtChecks: v === true })}
              />
              <FieldLabel htmlFor="check-blurts">
                Recognize each buzz and offer optional mic checks for blurts
              </FieldLabel>
            </Field>
          )}

          <ReadingOptions
            settings={rules}
            change={change}
            multiplayer={!rules.moderated}
            moderated={rules.moderated}
            bonuses={rules.kind !== "tossup"}
          />
        </SetupSection>
        <SetupSection
          {...section("Rules")}
          summary={[
            rules.kind !== "bonus" && `${rules.buzzSeconds}s to buzz`,
            rules.kind !== "tossup" && `${rules.bonusSeconds}s for bonuses`,
            rules.interrupts && rules.kind !== "bonus" && "Penalties on",
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          <div className="grid grid-cols-2 gap-4">
            {rules.kind !== "bonus" && (
              <NumberSelect
                label="Buzz window"
                value={rules.buzzSeconds}
                change={(buzzSeconds) => change({ buzzSeconds })}
                options={seconds([5, 10, 15, 20])}
              />
            )}
            {!rules.moderated && rules.kind !== "bonus" && (
              <NumberSelect
                label="Answer after buzz"
                value={rules.answerSeconds}
                change={(answerSeconds) => change({ answerSeconds })}
                options={seconds([5, 10, 15, 20, 30])}
              />
            )}
            {rules.kind !== "tossup" && (
              <NumberSelect
                label="Bonus discussion"
                value={rules.bonusSeconds}
                change={(bonusSeconds) => change({ bonusSeconds })}
                options={seconds([15, 20, 30, 45, 60])}
              />
            )}
          </div>
          {rules.kind !== "bonus" && (
            <Field orientation="horizontal">
              <Checkbox
                id="penalty"
                checked={rules.interrupts}
                onCheckedChange={(v) => change({ interrupts: v === true })}
              />
              <FieldLabel htmlFor="penalty">
                {individual
                  ? "Deduct 4 points for an incorrect interruption"
                  : "Give the opponent 4 points for an incorrect interruption"}
              </FieldLabel>
            </Field>
          )}
        </SetupSection>
      </div>
      {nameError && (
        <p role="alert" className="negative">
          Give each team a different name in Match. Remove any invisible
          characters.
        </p>
      )}
      {!rules.topics.length && (
        <p className="negative" role="alert">
          Select at least one topic.
        </p>
      )}
    </Dialog>
  );
}
