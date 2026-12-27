import type { PromptData } from "../../lib/questions";
import type { View } from "../../lib/room/types";
import type { Room } from "./state";
import { readingLength, readThrough } from "../../lib/questions";
import { readingMode, readingSpeed } from "../../lib/reading";
import { isReader } from "../../lib/room/types";
import {
  completedQuestions,
  current,
  isOnline,
  member,
  scores,
  standings,
  upcoming,
} from "./state";

// Up to one second of lookahead allows smooth local word pacing. Freeze the
// visible text at the recognized buzz even when the request arrives later.
function playerPrompt(room: Room, q: PromptData, now: number) {
  const s = room.state;
  const mode = readingMode(s.rules);
  if (s.rules.moderated || mode === "audio") return readThrough(q, 0);
  const at = s.buzz?.at ?? s.paused ?? now;
  if (mode === "instant" || (s.readEnd !== null && at >= s.readEnd))
    return readThrough(q, Infinity);
  const buffer = s.buzz || s.paused ? 0 : 1200;
  return readThrough(
    q,
    Math.floor(((at - s.started + buffer) * readingSpeed(s.rules)) / 60000) + 1,
  );
}

export function snapshot(
  room: Room,
  id: string,
  version: number,
  now: number,
): View {
  const s = room.state;
  const player = member(room, id);
  const live = s.phase === "open" || s.phase === "answer";
  const q = live || s.phase === "review" ? current(room) : null;
  const reveal = s.phase === "review" || isReader(s, id);
  return {
    ...s,
    version,
    now,
    me: id,
    members: room.members,
    count: room.deck.length,
    scores: scores(room),
    standings: standings(room),
    starter: room.starter,
    prompt: q
      ? reveal
        ? readThrough(q, Infinity)
        : playerPrompt(room, q, now)
      : null,
    solution: reveal ? q : null,
    onlineHost: isOnline(member(room, s.host), now),
    history: completedQuestions(room),
    reason: room.reason ?? undefined,
    upcoming: upcoming(room, now),
    rulings: reveal
      ? room.rulings
      : room.rulings.map((r) => ({ ...r, response: "" })),
    alerts: isReader(s, id)
      ? room.alerts.filter((alert) => !alert.dismissed)
      : [],
    messages: q?.bonus && player.seat === s.target ? room.messages : [],
  };
}

export function nextUpdate(room: Room, shown: number, now: number) {
  const s = room.state;
  if (s.paused || (s.phase !== "open" && s.phase !== "answer")) return Infinity;
  const clock = s.deadline ?? Infinity;
  if (
    readingMode(s.rules) !== "words" ||
    s.rules.moderated ||
    s.buzz ||
    !s.readEnd
  )
    return clock;
  if (shown >= readingLength(current(room))) return clock;
  // Refill the reading buffer before the client gets to the last word.
  return Math.min(
    clock,
    Math.max(now, s.started + (shown * 60000) / readingSpeed(s.rules) - 450),
  );
}
