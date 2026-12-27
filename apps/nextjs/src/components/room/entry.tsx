"use client";

import { useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";

import { Alert, AlertDescription } from "@scibo/ui/alert";
import { Button } from "@scibo/ui/button";
import { Checkbox } from "@scibo/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@scibo/ui/field";
import { Input } from "@scibo/ui/input";

import type { useRoom } from "~/lib/room/client";
import type { Competition } from "~/lib/room/types";
import { defaultRules, forCompetition, validRoomName } from "~/lib/room/types";
import { SwitchGroup } from "../controls";

type Props = Pick<
  ReturnType<typeof useRoom>,
  "enter" | "busy" | "error" | "invite" | "lastCode" | "rejoin"
>;

export function Entry({ invite, enter, busy, error, lastCode, rejoin }: Props) {
  const [mode, setMode] = useState<"create" | "join">(
    invite ? "join" : "create",
  );
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem("scibo.name") ?? "";
    } catch {
      return "";
    }
  });
  const [code, setCode] = useState(invite);
  const [competition, setCompetition] = useState<Competition>("teams");
  const [watch, setWatch] = useState(false);
  const [moderated, setModerated] = useState(false);
  const [checks, setChecks] = useState(false);

  return (
    <div className="fade-in mx-auto flex w-full max-w-sm flex-col gap-6">
      <h1 className="page-title">Multiplayer</h1>
      <SwitchGroup
        label="Room action"
        value={mode}
        options={[
          ["create", "Create room"],
          ["join", "Join room"],
        ]}
        onChange={setMode}
      />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            localStorage.setItem("scibo.name", name.trim());
          } catch {
            /* guest */
          }
          await enter(
            mode === "join"
              ? { type: "join", name, code, watch }
              : {
                  type: "create",
                  name,
                  rules: {
                    ...forCompetition(defaultRules, competition),
                    moderated,
                    blurtChecks: moderated && checks,
                  },
                },
          );
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="name">Your name</FieldLabel>
            <Input
              autoFocus
              autoComplete="nickname"
              id="name"
              required
              maxLength={24}
              className="h-10"
              placeholder="Display name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {!!name.trim() && !validRoomName(name) && (
              <p className="negative text-sm" role="alert">
                Remove invisible characters from your name.
              </p>
            )}
          </Field>
          {mode === "create" && (
            <Field>
              <FieldLabel>Play as</FieldLabel>
              <SwitchGroup
                label="Competition"
                value={competition}
                options={[
                  ["teams", "Teams"],
                  ["individual", "Free-for-all"],
                ]}
                onChange={setCompetition}
              />
            </Field>
          )}
          {mode === "join" ? (
            <>
              <Field>
                <FieldLabel htmlFor="room-code">Room code</FieldLabel>
                <Input
                  id="room-code"
                  required
                  minLength={6}
                  maxLength={6}
                  placeholder="6 characters"
                  autoComplete="off"
                  className="h-10"
                  value={code}
                  onChange={(e) =>
                    setCode(
                      e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z2-9]/g, "")
                        .slice(0, 6),
                    )
                  }
                />
              </Field>
              <Field orientation="horizontal">
                <Checkbox
                  id="watch"
                  checked={watch}
                  onCheckedChange={(v) => setWatch(v === true)}
                />
                <FieldLabel htmlFor="watch">Join as a spectator</FieldLabel>
              </Field>
            </>
          ) : (
            <Field>
              <Field orientation="horizontal">
                <Checkbox
                  id="moderate"
                  checked={moderated}
                  onCheckedChange={(v) => setModerated(v === true)}
                />
                <FieldLabel htmlFor="moderate">I’ll moderate</FieldLabel>
              </Field>
              {moderated && (
                <FieldDescription>
                  Read the questions and judge spoken answers.
                </FieldDescription>
              )}
              {moderated && (
                <>
                  <Field orientation="horizontal">
                    <Checkbox
                      id="check-blurts"
                      checked={checks}
                      onCheckedChange={(v) => setChecks(v === true)}
                    />
                    <FieldLabel htmlFor="check-blurts">
                      Enable blurt checks
                    </FieldLabel>
                  </Field>
                  <FieldDescription>
                    Tap to recognize each buzz. Players can opt into private mic
                    alerts. You make the call.
                  </FieldDescription>
                </>
              )}
            </Field>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Button
            type="submit"
            size="lg"
            disabled={
              busy ||
              !validRoomName(name) ||
              (mode === "join" && code.length !== 6)
            }
          >
            {busy
              ? "Connecting…"
              : mode === "join"
                ? "Join room"
                : "Create room"}{" "}
            <ArrowRight data-icon="inline-end" />
          </Button>
          {lastCode && (
            <Button type="button" variant="outline" onClick={rejoin}>
              Rejoin room {lastCode}
            </Button>
          )}
        </FieldGroup>
      </form>
      <details className="group text-muted-foreground text-sm">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-2">
          How to play{" "}
          <ChevronDown size={14} className="group-open:rotate-180" />
        </summary>
        <div className="mt-3 flex flex-col gap-3 leading-6">
          <p>
            Invite friends with a room code. Choose topics and rules in the
            lobby. Play free-for-all for individual scores, or seat up to four
            players per team and choose a captain.
          </p>
          <p>
            Press Space or tap Buzz in to claim a toss-up. A correct answer
            earns 4 points and the paired bonus in a scrimmage. A wrong
            interruption normally gives the other team 4 points and a reread.
          </p>
          <p>
            A bonus is worth 10 points. The captain answers for the team. In
            free-for-all, the toss-up winner answers alone. The host settles
            challenges before advancing.
          </p>
        </div>
      </details>
    </div>
  );
}
