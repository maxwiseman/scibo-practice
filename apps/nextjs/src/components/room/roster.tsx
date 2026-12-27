"use client";

import { useState } from "react";
import {
  Check,
  Cog,
  Copy,
  Crown,
  Ellipsis,
  Lock,
  Scale,
  Users,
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

import type { Send } from "~/lib/room/client";
import type { Member, Seat, View } from "~/lib/room/types";
import { allTopics, packetName, topics } from "~/lib/questions";
import { readingMode, readingSpeed, voiceRate } from "~/lib/reading";
import {
  audioRoom,
  isReader,
  isTeam,
  OFFLINE_MS,
  teams,
} from "~/lib/room/types";
import { enableReading } from "~/lib/use-reading";
import { Dialog } from "../controls";
import { Listen } from "../question";
import { RoomSettings } from "./settings";

export interface RoomProps {
  view: View;
  send: Send;
  disconnected: boolean;
  busy: boolean;
  me: Member;
  now: number;
}

export function Invite({ code }: { code: string }) {
  const [showLink, setShowLink] = useState(false);
  const link = new URL(`/multiplayer?room=${code}`, location.origin).href;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="quiet hidden sm:inline">Room</span>
      <span className="font-mono text-base font-semibold tracking-[0.12em]">
        {code}
      </span>
      <Button
        variant="ghost"
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            toast.success("Invite link copied");
          } catch {
            setShowLink(true);
          }
        }}
        aria-label="Invite"
      >
        <Copy data-icon="inline-start" />
        <span className="hidden sm:inline">Invite</span>
      </Button>
      {showLink && (
        <Dialog title="Invite your team" close={() => setShowLink(false)}>
          <p className="quiet">Share this link or the code {code}.</p>
          <input
            className="w-full rounded-lg border p-2"
            aria-label="Invite link"
            readOnly
            value={link}
            onFocus={(e) => e.target.select()}
          />
        </Dialog>
      )}
    </div>
  );
}

function MemberActions({
  view: s,
  me,
  send,
  target,
}: RoomProps & { target: Member }) {
  const hosting = s.host === me.id;
  const self = target.id === me.id;
  const canMove =
    !isReader(s, target.id) &&
    (hosting
      ? s.phase === "lobby" ||
        s.paused !== null ||
        s.phase === "halftime" ||
        s.phase === "review"
      : self && s.phase === "lobby" && !s.locked);
  const seats: Seat[] =
    s.rules.competition === "individual"
      ? ["play", "watch"]
      : ["A", "B", "watch"];
  const canCaptain =
    hosting &&
    isTeam(target.seat) &&
    s.captains[target.seat] !== target.id &&
    (canMove || (s.phase === "answer" && !s.buzz));
  if (!canMove && !canCaptain && (!hosting || self)) return null;

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Manage ${target.name}`}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-max max-w-[min(18rem,90vw)]"
        align="end"
      >
        <DropdownMenuGroup>
          {canMove &&
            seats.map(
              (seat) =>
                target.seat !== seat && (
                  <DropdownMenuItem
                    key={seat}
                    onSelect={() =>
                      void send({ action: "seat", seat, id: target.id })
                    }
                  >
                    {seat === "watch"
                      ? "Move to spectators"
                      : seat === "play"
                        ? "Move to players"
                        : `Move to ${s.rules.names[seat]}`}
                  </DropdownMenuItem>
                ),
            )}
          {canCaptain && (
            <DropdownMenuItem
              onSelect={() => void send({ action: "captain", id: target.id })}
            >
              Make captain
            </DropdownMenuItem>
          )}
          {hosting &&
            !self &&
            (!s.rules.moderated ||
              target.seat === "watch" ||
              s.phase === "lobby") && (
              <DropdownMenuItem
                onSelect={() => void send({ action: "host", id: target.id })}
              >
                Transfer host
              </DropdownMenuItem>
            )}
          {hosting && !self && (
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => void send({ action: "remove", id: target.id })}
            >
              Remove from room
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Row({ target, ...props }: RoomProps & { target: Member }) {
  const { view: s, me, now } = props;
  const captain = isTeam(target.seat) && target.id === s.captains[target.seat];
  const away = now - target.lastSeen >= OFFLINE_MS;
  return (
    <li className="border-border/70 flex min-h-11 items-center gap-2 border-b text-sm">
      <span className="min-w-0 truncate font-medium" title={target.name}>
        {target.name}
      </span>
      {captain && (
        <Crown
          size={15}
          className="text-muted-foreground"
          aria-label="Captain"
        />
      )}
      {target.id === me.id && target.id !== s.host && (
        <span className="text-muted-foreground text-xs">You</span>
      )}
      {target.id === s.host && (
        <span className="text-muted-foreground text-xs">
          {target.id === me.id && "You · "}
          {s.rules.moderated ? "Moderator" : "Host"}
        </span>
      )}
      <span className="ml-auto" />
      {away ? (
        <span className="text-muted-foreground text-xs">Offline</span>
      ) : (
        s.phase === "lobby" &&
        target.seat !== "watch" &&
        (target.ready ? (
          <Check size={15} aria-label="Ready" className="positive" />
        ) : (
          <span className="text-muted-foreground text-xs">Waiting</span>
        ))
      )}
      <MemberActions {...props} target={target} />
    </li>
  );
}

export function Roster(props: RoomProps) {
  const { view: s, me, send, busy } = props;
  const hosting = s.host === me.id;
  const players = (seat: Seat) => s.members.filter((p) => p.seat === seat);
  const move =
    s.phase === "lobby" && !isReader(s, me.id) && (!s.locked || hosting);
  return (
    <div className="flex flex-col gap-6">
      {s.rules.competition === "individual" ? (
        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-medium">
              Players{" "}
              <span className="quiet ml-1">{players("play").length}</span>
            </h3>
            {move && me.seat === "watch" && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  send({ action: "seat", seat: "play", id: me.id })
                }
              >
                Join players
              </Button>
            )}
          </div>
          <ul>
            {players("play").map((p) => (
              <Row key={p.id} target={p} {...props} />
            ))}
          </ul>
          {!players("play").length && (
            <p className="quiet py-3">Waiting for players</p>
          )}
        </section>
      ) : (
        <div className="grid min-w-0 gap-6 sm:grid-cols-2 sm:gap-12">
          {teams.map((team) => (
            <section key={team} className="min-w-0">
              <div className="mb-3 flex min-h-7 items-center justify-between gap-2">
                <h3 className="truncate font-medium">
                  {s.rules.names[team]}{" "}
                  <span className="quiet ml-1">{players(team).length}/4</span>
                </h3>
                {move && me.seat !== team && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Join ${s.rules.names[team]}`}
                    disabled={busy || players(team).length >= 4}
                    onClick={() =>
                      send({ action: "seat", seat: team, id: me.id })
                    }
                  >
                    Join
                  </Button>
                )}
              </div>
              <ul>
                {players(team).map((p) => (
                  <Row key={p.id} target={p} {...props} />
                ))}
                {!players(team).length && (
                  <li className="quiet py-3">Open seats</li>
                )}
              </ul>
            </section>
          ))}
        </div>
      )}
      {!!players("watch").length && (
        <section>
          <h3 className="quiet">
            {s.rules.moderated ? "Moderator & spectators" : "Spectators"}
          </h3>
          <ul>
            {players("watch").map((p) => (
              <Row key={p.id} target={p} {...props} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function Lobby(props: RoomProps) {
  const { view: s, me, busy, send, now } = props;
  const [settings, setSettings] = useState(false);
  const hosting = s.host === me.id;
  const rules = s.rules;
  const individual = rules.competition === "individual";
  const players = s.members.filter((p) => p.seat !== "watch");
  const ready = players.filter((p) => p.ready && now - p.lastSeen < OFFLINE_MS);
  return (
    <div className="fade-in flex flex-col gap-8 sm:gap-10">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="page-title">
            {s.reviewSet
              ? "Shared review"
              : individual
                ? "Free-for-all"
                : rules.kind === "both"
                  ? "Scrimmage"
                  : rules.kind === "bonus"
                    ? "Bonus drill"
                    : "Toss-up drill"}
          </h1>
          <p className="quiet leading-6">
            {s.reviewSet ? (
              [
                s.reviewSet.tossups > 0 &&
                  `${s.reviewSet.tossups} missed toss-up${s.reviewSet.tossups === 1 ? "" : "s"}`,
                s.reviewSet.bonuses > 0 &&
                  `${s.reviewSet.bonuses} missed bonus${s.reviewSet.bonuses === 1 ? "" : "es"}`,
              ]
                .filter(Boolean)
                .join(" · ")
            ) : (
              <>
                {individual && rules.kind === "both" && "Earn bonuses · "}
                {rules.count === 1
                  ? rules.kind === "bonus"
                    ? "1 bonus"
                    : "1 toss-up"
                  : "Up to " +
                    rules.count +
                    (rules.kind === "bonus" ? " bonuses" : " toss-ups")}{" "}
                ·{" "}
                {rules.topics.length === allTopics.length
                  ? "All topics"
                  : rules.topics.length > 2
                    ? `${rules.topics.length} topics`
                    : rules.topics.map((t) => topics[t]).join(", ")}
                {rules.format !== "both" &&
                  ` · ${rules.format === "multipleChoice" ? "Multiple choice" : "Short answer"}`}
              </>
            )}
            {" · "}
            {rules.moderated
              ? "Moderator reads aloud"
              : audioRoom(s)
                ? `Audio only · ${voiceRate(readingSpeed(rules))}×`
                : readingMode(rules) === "words"
                  ? `Word by word · ${readingSpeed(rules)} wpm`
                  : "Instant reading"}
            {rules.packet && " · " + packetName(rules.packet)}
            {rules.halfMinutes > 0 && ` · ${rules.halfMinutes} min halves`}
          </p>
        </div>
        {hosting && s.reviewSet && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => send({ action: "cancelReview" })}
          >
            New questions
          </Button>
        )}
        {hosting && !s.reviewSet && (
          <Button variant="outline" onClick={() => setSettings(true)}>
            <Cog data-icon="inline-start" />
            Settings
          </Button>
        )}
      </div>
      {s.locked && (
        <p className="quiet flex items-center gap-2">
          <Lock size={14} />
          Room locked
        </p>
      )}
      {rules.moderated && rules.blurtChecks && rules.kind !== "bonus" && (
        <p className="quiet">
          {hosting
            ? "Blurt checks enabled. Recognize each buzz before the player answers. Alerts are optional and only you can see them."
            : "Wait for recognition before speaking. Tap Mic off to opt into blurt checks on this device. No mic is required."}
        </p>
      )}
      {audioRoom(s) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="quiet">
            The question and choices stay hidden until review.
          </p>
          <Listen
            question={{ id: "sample" }}
            speed={readingSpeed(rules)}
            sample
          />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-2">
          <p className="flex items-center gap-2 text-sm">
            <Users size={16} />
            {ready.length} of {players.length} ready
          </p>
          {s.reviewSet?.bonuses ? (
            <p className="quiet">
              Bonuses return to the original side when possible.
            </p>
          ) : !players.length ? (
            <p className="quiet">Invite players to start.</p>
          ) : players.length === 1 && !s.reviewSet && !individual && hosting ? (
            <p className="quiet">Invite teammates or start a one-team drill.</p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {me.seat !== "watch" && !hosting && (
            <Button
              size="lg"
              variant={me.ready ? "outline" : "default"}
              disabled={busy}
              onClick={() => {
                if (audioRoom(s) && !me.ready) enableReading();
                void send({ action: "ready", value: !me.ready });
              }}
            >
              {me.ready ? "Not ready" : "Ready up"}
            </Button>
          )}
          {hosting && (
            <Button
              size="lg"
              disabled={
                busy || !players.length || players.length !== ready.length
              }
              onClick={() => {
                if (audioRoom(s)) enableReading();
                void send({ action: "start" });
              }}
            >
              {busy
                ? "Starting…"
                : s.reviewSet
                  ? "Start review"
                  : "Start match"}
            </Button>
          )}
        </div>
      </div>
      <h2 className="sr-only">Roster</h2>
      <Roster {...props} />
      <details className="quiet">
        <summary className="flex w-fit cursor-pointer items-center gap-2">
          <Scale size={15} /> Match rules
        </summary>
        <div className="mt-3 flex flex-col gap-2 leading-relaxed">
          {rules.topics.length > 2 &&
            rules.topics.length < allTopics.length && (
              <p>{rules.topics.map((t) => topics[t]).join(", ")}</p>
            )}
          <p>
            Use player menus to change seats
            {!individual && " or assign captains"}.
          </p>
          {rules.moderated && (
            <p>
              The moderator can read in person or play the question aloud on
              their device. Playback stops at a buzz and starts the clock when
              the reading finishes.
            </p>
          )}
          {rules.kind !== "bonus" && (
            <p>
              4 points per toss-up. Buzz in within {rules.buzzSeconds}s of the
              reading.
              {rules.moderated
                ? " Answer aloud when recognized."
                : ` You have ${rules.answerSeconds}s to submit.`}
              {rules.interrupts &&
                (rules.moderated || readingMode(rules) !== "instant") &&
                (individual
                  ? " A missed interruption costs 4 points."
                  : " A missed interruption gives 4 points to the other team.")}
            </p>
          )}
          {rules.kind !== "tossup" && (
            <p>
              10 points per bonus. {individual ? "Players" : "Captains"} have{" "}
              {rules.bonusSeconds}s to answer after reading.{" "}
              {s.reviewSet
                ? "Missed bonuses are replayed separately. No additional bonuses are earned."
                : individual
                  ? rules.kind === "both"
                    ? "The toss-up winner answers alone."
                    : "Players take turns."
                  : rules.kind === "both"
                    ? "Only the winning team can answer."
                    : "Teams take turns."}
              {(audioRoom(s) || rules.moderated) &&
                " Repeating a bonus pauses the answer clock for the full reading."}
            </p>
          )}
          <p>
            A challenge pauses the half clock. Each{" "}
            {individual ? "player" : "team"} gets up to two unsuccessful answer
            challenges per match.
          </p>
          {s.starter && !s.reviewSet && (
            <p>
              Using the starter set. The match may be shorter if you select a
              narrow topic.
            </p>
          )}
        </div>
      </details>
      {settings && (
        <RoomSettings
          initial={rules}
          close={() => setSettings(false)}
          busy={busy}
          save={(rules) => send({ action: "settings", rules })}
        />
      )}
    </div>
  );
}
