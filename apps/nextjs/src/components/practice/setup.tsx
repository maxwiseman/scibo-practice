"use client";

import type { ReactNode } from "react";
import { useId, useState } from "react";
import {
  BookmarkPlus,
  ChevronDown,
  Ellipsis,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@scibo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@scibo/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@scibo/ui/field";
import { Input } from "@scibo/ui/input";

import type { Preset, Settings } from "~/lib/progress";
import type { Filters } from "~/lib/questions";
import type { ReadingSettings } from "~/lib/reading";
import type { Rules } from "~/lib/room/types";
import { uniqueId } from "~/lib/id";
import { savePreset, useProfile } from "~/lib/profile";
import { modeLabels } from "~/lib/progress";
import { allTopics, packetName, topics } from "~/lib/questions";
import { readingMode, readingSpeed, voiceRate } from "~/lib/reading";
import { Dialog } from "../controls";

export function topicSummary({ topics: selected }: Filters) {
  return selected.length === allTopics.length
    ? "All topics"
    : selected.length > 2
      ? `${selected.length} topics`
      : selected.map((t) => topics[t]).join(", ");
}

export function questionSummary(
  s: Filters & { paired?: boolean },
  includeKind = true,
) {
  return [
    topicSummary(s),
    includeKind &&
      (s.paired
        ? "Scrimmage"
        : s.kind === "tossup"
          ? "Toss-ups"
          : s.kind === "bonus"
            ? "Bonuses"
            : "Mixed"),
    s.format === "both"
      ? "All formats"
      : s.format === "multipleChoice"
        ? "Multiple choice"
        : "Short answer",
    s.packet && packetName(s.packet),
  ]
    .filter(Boolean)
    .join(" · ");
}
export function readingSummary(s: ReadingSettings) {
  const mode = readingMode(s);
  const speed = readingSpeed(s);
  return mode === "instant"
    ? "Instant"
    : mode === "words"
      ? `Word by word · ${speed} wpm`
      : `Audio only · ${voiceRate(speed)}×`;
}
export function practiceSummary(s: Settings) {
  return [
    modeLabels[s.mode],
    s.length + (s.paired ? " toss-ups" : " questions"),
    { timed: "Timed", buzzer: "Buzzer", untimed: "Untimed" }[s.clock],
  ].join(" · ");
}

export function useSections() {
  const [active, setActive] = useState<string | null>(null);
  const section = (title: string) => ({
    title,
    open: active === title,
    toggle: () => setActive(active === title ? null : title),
  });
  return { active, section, collapse: () => setActive(null) };
}
export function SetupSection({
  title,
  summary,
  children,
  open,
  toggle,
}: {
  title: string;
  summary: string;
  children: ReactNode;
  open: boolean;
  toggle: () => void;
}) {
  const id = useId();
  return (
    <section>
      <button
        type="button"
        className="hover:bg-muted/50 -mx-3 flex w-[calc(100%+1.5rem)] items-center justify-between gap-4 rounded-lg px-3 py-3 text-left"
        aria-expanded={open}
        aria-controls={id}
        onClick={toggle}
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-medium">{title}</span>
          <span className={open ? "sr-only" : "quiet wrap-anywhere"}>
            {summary}
          </span>
        </span>
        <ChevronDown
          size={16}
          className={open ? "rotate-180" : undefined}
          aria-hidden
        />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <FieldGroup className="gap-4 pt-1 pb-4">{children}</FieldGroup>
        )}
      </div>
    </section>
  );
}

type Draft =
  | { type: "practice"; settings: Settings }
  | { type: "room"; settings: Rules };

function describe(draft: Draft) {
  const s = draft.settings;
  const mode =
    draft.type === "practice"
      ? draft.settings.paired
        ? "Scrimmage"
        : modeLabels[draft.settings.mode]
      : draft.settings.competition === "individual"
        ? "Free-for-all"
        : "Teams";
  const read =
    "moderated" in s && s.moderated
      ? "Moderator"
      : readingSummary(s).split(" · ")[0];
  return [topicSummary(s), mode, read].join(" · ");
}
function NamePreset({
  draft,
  initial,
  close,
}: {
  draft: Draft;
  initial?: Preset;
  close: () => void;
}) {
  const { profile, volatile } = useProfile();
  const solo = draft.type === "practice";
  const [name, setName] = useState(initial?.name ?? "");
  const title = initial
    ? "Rename preset"
    : solo
      ? "Save drill"
      : "Save rule preset";
  const id = useId();
  const duplicate = profile?.presets?.some(
    (p) =>
      p.type === draft.type &&
      p.id !== initial?.id &&
      p.name.toLowerCase() === name.trim().toLowerCase(),
  );
  return (
    <Dialog title={title} close={close}>
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || duplicate || !profile) return;
          savePreset({
            ...draft,
            id: initial?.id ?? uniqueId(),
            name: name.trim(),
            at: Date.now(),
          });
          toast.success(
            initial ? "Name updated" : solo ? "Drill saved" : "Rules saved",
          );
          close();
        }}
      >
        <Field data-invalid={!!duplicate}>
          <FieldLabel htmlFor={id}>
            {solo ? "Drill name" : "Preset name"}
          </FieldLabel>
          <Input
            id={id}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={solo ? "Physics warm-up" : "Saturday scrimmage"}
            required
            maxLength={60}
            autoComplete="off"
            aria-invalid={!!duplicate}
          />
          {duplicate && (
            <p className="negative text-sm" role="alert">
              That name is already in use.
            </p>
          )}
          <p className="quiet wrap-anywhere">{describe(draft)}</p>
          {volatile && (
            <p role="alert" className="quiet">
              Storage is unavailable. This preset is temporary.
            </p>
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={!name.trim() || !!duplicate || !profile}
          >
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function SavePreset({
  draft,
  disabled,
}: {
  draft: Draft;
  disabled?: boolean;
}) {
  const [naming, setNaming] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="min-h-9 px-1.5"
        onClick={() => setNaming(true)}
        disabled={disabled}
      >
        <BookmarkPlus className="max-[350px]:hidden" data-icon="inline-start" />
        {draft.type === "practice" ? "Save drill" : "Save preset"}
      </Button>
      {naming && <NamePreset draft={draft} close={() => setNaming(false)} />}
    </>
  );
}

type PresetProps = (
  | {
      type: "practice";
      settings: Settings;
      start: (s: Settings) => void;
      load: (s: Settings) => void;
    }
  | { type: "room"; settings: Rules; load: (s: Rules) => void }
) & { disabled?: boolean };

export function SavedPresets(props: PresetProps) {
  const { profile } = useProfile();
  const [renaming, setRenaming] = useState<Preset>();
  const [undo, setUndo] = useState<{ before: Preset; after?: number }>();
  const [expanded, setExpanded] = useState(false);
  const list = (profile?.presets ?? [])
    .filter((p) => p.type === props.type)
    .sort((a, b) => b.at - a.at);
  // Only offer Undo while another tab hasn't changed the same preset.
  const canUndo =
    undo &&
    list.find((p) => p.id === undo.before.id)?.at === undo.after &&
    !list.some(
      (p) =>
        p.id !== undo.before.id &&
        p.name.toLowerCase() === undo.before.name.toLowerCase(),
    );
  if (!list.length && !canUndo) return null;
  function load(p: Preset, launch = false) {
    if (props.type === "practice" && p.type === "practice") {
      if (launch) props.start(p.settings);
      else props.load(p.settings);
    } else if (props.type === "room" && p.type === "room")
      props.load(p.settings);
  }
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <h3 className="quiet">
        {props.type === "practice" ? "Saved drills" : "Saved rules"}
      </h3>
      {undo && canUndo && (
        <div
          className="flex items-center justify-between gap-2 text-sm"
          role="status"
        >
          <span className="min-w-0 truncate">
            {undo.before.name} {undo.after ? "updated" : "deleted"}
          </span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              savePreset(undo.before);
              setUndo(undefined);
            }}
          >
            Undo
          </Button>
        </div>
      )}
      {list.slice(0, expanded ? list.length : 3).map((p) => {
        const solo = p.type === "practice";
        const Icon = solo ? Play : SlidersHorizontal;
        return (
          <div key={p.id} className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => load(p, true)}
              aria-label={
                solo ? `Start drill ${p.name}` : `Load rules ${p.name}`
              }
              className="hover:bg-muted/60 flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-2 text-left"
            >
              <Icon size={15} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">{p.name}</span>
                <span
                  className="text-muted-foreground line-clamp-2 text-xs wrap-anywhere"
                  title={describe(p)}
                >
                  {describe(p)}
                </span>
              </span>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Manage ${p.name}`}
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-max max-w-[min(18rem,90vw)]"
                align="end"
              >
                <DropdownMenuGroup>
                  <DropdownMenuItem onSelect={() => load(p)}>
                    Load settings
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setRenaming(p)}>
                    Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={props.disabled}
                    onSelect={() => {
                      const draft: Draft =
                        props.type === "practice"
                          ? { type: "practice", settings: props.settings }
                          : { type: "room", settings: props.settings };
                      const at = Date.now();
                      savePreset({ ...draft, id: p.id, name: p.name, at });
                      setUndo({ before: p, after: at });
                    }}
                  >
                    Replace with current settings
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => {
                      savePreset(p, true);
                      setUndo({ before: p });
                    }}
                  >
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      })}
      {list.length > 3 && (
        <button
          className="text-action self-start py-1"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
      {renaming && (
        <NamePreset
          initial={renaming}
          draft={renaming}
          close={() => setRenaming(undefined)}
        />
      )}
    </div>
  );
}
