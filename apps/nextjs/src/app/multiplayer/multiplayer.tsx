"use client";

import { useState } from "react";
import {
  ArrowLeft,
  Download,
  Ellipsis,
  History,
  Lock,
  LockOpen,
  LogOut,
  Pause,
  Play,
  Shuffle,
  Users,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@scibo/ui/alert";
import { Button } from "@scibo/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@scibo/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@scibo/ui/field";
import { Input } from "@scibo/ui/input";
import { NativeSelect, NativeSelectOption } from "@scibo/ui/native-select";

import type { RoomProps } from "~/components/room/roster";
import type { Team } from "~/lib/room/types";
import {
  Clock,
  Dialog,
  Loading,
  SwitchGroup,
  useNow,
} from "~/components/controls";
import { Navigation } from "~/components/navigation";
import { BlurtMic } from "~/components/room/blurt-mic";
import { useBuzzerSound } from "~/components/room/buzzer-sound";
import { Entry } from "~/components/room/entry";
import { Leaderboard, Leaders } from "~/components/room/leaderboard";
import { Turn } from "~/components/room/live";
import { exportMatch, HistoryList, Recap } from "~/components/room/recap";
import { Invite, Lobby, Roster } from "~/components/room/roster";
import { useRoom } from "~/lib/room/client";
import { audioRoom, canClaimHost, OFFLINE_MS } from "~/lib/room/types";
import { useReading } from "~/lib/use-reading";

function Adjust({
  view: s,
  busy,
  send,
  close,
}: RoomProps & { close: () => void }) {
  const individual = s.rules.competition === "individual";
  const [player, setPlayer] = useState(s.standings[0]?.id ?? "");
  const [team, setTeam] = useState<Team>("A");
  const [delta, setDelta] = useState("4");
  const [label, setLabel] = useState("");
  const last = s.adjustments.at(-1);
  return (
    <Dialog title="Adjust score" close={close}>
      <FieldGroup>
        {individual ? (
          <Field>
            <FieldLabel htmlFor="player">Player</FieldLabel>
            <NativeSelect
              id="player"
              className="w-full"
              value={player}
              onChange={(e) => setPlayer(e.target.value)}
            >
              {s.standings.map((p) => (
                <NativeSelectOption value={p.id} key={p.id}>
                  {p.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        ) : (
          <SwitchGroup
            label="Team"
            value={team}
            onChange={setTeam}
            options={[
              ["A", s.rules.names.A],
              ["B", s.rules.names.B],
            ]}
          />
        )}
        <Field>
          <FieldLabel htmlFor="points">Points to add or subtract</FieldLabel>
          <Input
            id="points"
            type="number"
            max={100}
            min={-100}
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="reason">Reason</FieldLabel>
          <Input
            id="reason"
            maxLength={80}
            placeholder="Optional note"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </Field>
        <Button
          disabled={
            busy ||
            !Number.isInteger(Number(delta)) ||
            !Number(delta) ||
            Math.abs(Number(delta)) > 100
          }
          onClick={async () => {
            if (
              await send(
                individual
                  ? {
                      action: "adjustPlayer",
                      id: player,
                      delta: Number(delta),
                      label,
                    }
                  : { action: "adjust", team, delta: Number(delta), label },
              )
            )
              close();
          }}
        >
          Apply adjustment
        </Button>
        {last && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => send({ action: "undoAdjustment" })}
          >
            Undo last change ({last.delta > 0 ? "+" : ""}
            {last.delta})
          </Button>
        )}
      </FieldGroup>
    </Dialog>
  );
}

function Score({ view: s, me, now }: RoomProps) {
  const halfEnd = s.halfEnd;
  return (
    <div className="flex flex-col gap-2">
      {s.rules.competition === "individual" ? (
        <Leaders view={s} />
      ) : (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
          <span className="truncate text-right font-medium">
            {s.rules.names.A}
          </span>
          <span className="flex gap-3 text-2xl font-medium tabular-nums">
            {s.scores.A}
            <span className="text-muted-foreground">–</span>
            {s.scores.B}
          </span>
          <span className="truncate font-medium">{s.rules.names.B}</span>
        </div>
      )}
      <div className="quiet flex flex-wrap items-center justify-center gap-2 text-center tabular-nums">
        {s.tieBreak && (
          <span>
            {s.rules.competition === "individual" ? "Sudden death" : "Tiebreak"}{" "}
            ·
          </span>
        )}
        <span>
          {s.index + 1} of {s.count}
        </span>
        ·
        <span>
          {me.seat === "watch"
            ? s.rules.moderated && s.host === me.id
              ? "Moderator"
              : "Spectator"
            : me.seat === "play"
              ? "Free-for-all"
              : `${s.rules.names[me.seat]}${s.captains[me.seat] === me.id ? " captain" : ""}`}
        </span>
        {halfEnd !== null && (
          <>
            · Half {s.half}
            <Clock
              label="Half clock"
              ms={halfEnd - (s.paused ?? s.challenge?.at ?? now)}
            />
          </>
        )}
      </div>
    </div>
  );
}

function Connected({
  token,
  offset,
  ...props
}: RoomProps & { token: string; offset: number }) {
  const { view: s, me, send, now, busy } = props;
  const sound = useBuzzerSound(s, now);
  const listening =
    audioRoom(s) &&
    !s.buzz &&
    !s.paused &&
    (s.phase === "open" || s.phase === "answer") &&
    (s.readEnd === null || (s.readEnd > s.started && now < s.readEnd));
  const audio = useReading({
    endpoint: "rooms",
    request:
      listening && !props.disconnected
        ? { code: s.code, token, turn: s.turn }
        : null,
    recordingKey:
      s.recordingTurn !== undefined &&
      (s.phase === "open" || s.phase === "answer")
        ? `${s.code}-${s.match}-${s.recordingTurn}`
        : undefined,
    startAt: s.readEnd === null ? null : s.started,
    offset,
  });
  const [panel, setPanel] = useState<
    "roster" | "history" | "score" | "leave" | "finish" | "void" | null
  >(null);
  const close = () => setPanel(null);
  const hosting = me.id === s.host;
  const active = s.phase !== "lobby" && s.phase !== "finished";
  const host = s.members.find((p) => p.id === s.host);
  const away = host && now - host.lastSeen >= OFFLINE_MS;
  const canClaim = canClaimHost(s, s.members, me, now);
  const canAdjust =
    s.phase === "review" || s.paused !== null || s.phase === "halftime";

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Invite code={s.code} />
        <div className="flex flex-wrap items-center gap-1 sm:gap-2">
          {s.rules.moderated &&
            s.rules.blurtChecks &&
            s.rules.kind !== "bonus" &&
            s.phase !== "finished" &&
            me.seat !== "watch" &&
            !props.disconnected && <BlurtMic {...props} />}
          {active && (
            <>
              {hosting && s.phase !== "halftime" && (
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busy || !!s.challenge}
                  aria-label={s.paused ? "Resume match" : "Pause match"}
                  onClick={() =>
                    send({ action: s.paused ? "resume" : "pause" })
                  }
                >
                  {s.paused ? <Play /> : <Pause />}
                </Button>
              )}
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Match controls"
                  >
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  className="w-max max-w-[min(18rem,90vw)]"
                  align="end"
                >
                  <DropdownMenuGroup>
                    <DropdownMenuItem onSelect={() => setPanel("roster")}>
                      <Users /> Roster
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setPanel("history")}>
                      <History />
                      Score sheet
                    </DropdownMenuItem>
                    <DropdownMenuCheckboxItem
                      checked={sound.enabled}
                      onCheckedChange={sound.toggle}
                    >
                      Buzzer sound
                    </DropdownMenuCheckboxItem>
                    {hosting && (
                      <>
                        <DropdownMenuItem
                          disabled={!canAdjust}
                          onSelect={() => setPanel("score")}
                        >
                          Adjust score
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={
                            !!s.paused ||
                            s.phase === "halftime" ||
                            s.reason === "void"
                          }
                          onSelect={() => setPanel("void")}
                        >
                          Void question
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    {hosting && (
                      <DropdownMenuItem
                        disabled={!!s.challenge}
                        onSelect={() => setPanel("finish")}
                      >
                        End match
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => setPanel("leave")}
                    >
                      <LogOut />
                      Leave room
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
          {!active && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Room options"
                  title="Room options"
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-max max-w-[min(18rem,90vw)]"
              >
                <DropdownMenuGroup>
                  {s.phase === "finished" && (
                    <DropdownMenuItem onSelect={() => exportMatch(s)}>
                      <Download /> Download score sheet
                    </DropdownMenuItem>
                  )}
                  {hosting && s.phase === "lobby" && (
                    <>
                      {s.rules.competition !== "individual" && (
                        <DropdownMenuItem
                          disabled={busy}
                          onSelect={() => void send({ action: "balance" })}
                        >
                          <Shuffle /> Balance teams
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        disabled={busy}
                        onSelect={() =>
                          void send({ action: "lock", value: !s.locked })
                        }
                      >
                        {s.locked ? (
                          <>
                            <LockOpen /> Unlock room
                          </>
                        ) : (
                          <>
                            <Lock /> Lock room
                          </>
                        )}
                      </DropdownMenuItem>
                    </>
                  )}
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => setPanel("leave")}
                  >
                    <LogOut /> Leave room
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {away && !hosting && (
        <Alert>
          <AlertTitle>Host disconnected</AlertTitle>
          <AlertDescription>
            {canClaim ? (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => send({ action: "claim" })}
              >
                {s.rules.moderated && me.seat !== "watch"
                  ? "Host with automatic reading"
                  : "Take over hosting"}
              </Button>
            ) : s.rules.moderated ? (
              "A spectator can take over as moderator."
            ) : (
              "A player can take over hosting."
            )}
          </AlertDescription>
        </Alert>
      )}
      {s.phase === "lobby" ? (
        <Lobby {...props} />
      ) : s.phase === "finished" ? (
        <Recap {...props} />
      ) : (
        <>
          <Score {...props} />
          {listening && audio.problem && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <span className="quiet">
                {audio.problem === "blocked"
                  ? "Tap to enable sound on this device."
                  : "Couldn’t load the reading."}
              </span>
              <Button variant="outline" onClick={audio.retry}>
                {audio.problem === "blocked" ? "Enable sound" : "Retry audio"}
              </Button>
            </div>
          )}
          <Turn
            key={`${s.match}-${s.index}-${s.earned}-${s.rulings.length}`}
            {...props}
          />
        </>
      )}
      {panel === "roster" && (
        <Dialog title="Roster" close={close} wide>
          {hosting && (
            <Button
              className="w-fit"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void send({ action: "lock", value: !s.locked })}
            >
              {s.locked ? (
                <>
                  <LockOpen /> Unlock room
                </>
              ) : (
                <>
                  <Lock /> Lock room
                </>
              )}
            </Button>
          )}
          {hosting && active && !canAdjust && (
            <p className="quiet">Pause the match to make substitutions.</p>
          )}
          <Roster {...props} />
        </Dialog>
      )}
      {panel === "history" && (
        <Dialog title="Score sheet" close={close} wide>
          {s.rules.competition === "individual" && <Leaderboard view={s} />}
          <HistoryList view={s} />
        </Dialog>
      )}
      {panel === "score" && <Adjust {...props} close={close} />}
      {(panel === "leave" || panel === "finish" || panel === "void") && (
        <Dialog
          title={
            panel === "leave"
              ? "Leave room?"
              : panel === "finish"
                ? "End match?"
                : "Void this question?"
          }
          close={close}
        >
          <p className="quiet">
            {panel === "leave"
              ? hosting && s.members.length > 1
                ? "Hosting will pass to another member. You’ll give up your seat."
                : "You’ll give up your seat in this room."
              : panel === "finish"
                ? "This ends play for everyone. Any question still in progress will be dropped."
                : "All points on this question will be removed and it won’t count toward personal progress."}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                if (await send({ action: panel })) close();
              }}
            >
              {panel === "leave"
                ? "Leave room"
                : panel === "finish"
                  ? "End match"
                  : "Void question"}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function Multiplayer() {
  const room = useRoom();
  const { view, send, busy, offset } = room;
  const active = view && view.phase !== "lobby" && view.phase !== "finished";
  const now = useNow(!!view, active ? 100 : 1000) + offset;
  const me = view?.members.find((p) => p.id === view.me);
  return (
    <>
      <main className="page-width my-auto flex flex-col gap-7 py-9 sm:gap-10 sm:py-14">
        {room.disconnected && (
          <Alert>
            <AlertTitle>Reconnecting…</AlertTitle>
            <AlertDescription>
              <span>The server keeps time. Your seat is reserved.</span>
              <div className="flex gap-2">
                <Button variant="outline" onClick={room.retry}>
                  Try now
                </Button>
                <Button variant="ghost" onClick={room.exit}>
                  <ArrowLeft data-icon="inline-start" />
                  Back
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}
        {!room.ready || (room.session && !view) ? (
          !room.disconnected && <Loading label="Connecting…" />
        ) : view && me && room.session ? (
          <Connected
            {...{ view, send, me, now, offset }}
            token={room.session.token}
            disconnected={room.disconnected}
            busy={busy || room.disconnected}
          />
        ) : (
          <Entry {...room} />
        )}
      </main>
      {!active && <Navigation />}
    </>
  );
}
