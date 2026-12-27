import type {
  Adjustment,
  Common,
  Competition,
  Member,
  Message,
  Result,
  Round,
  Rules,
  Ruling,
  Standing,
  Team,
  View,
  VoiceAlert,
} from "../../lib/room/types";
import { points } from "../../lib/questions";
import {
  nextBonus,
  OFFLINE_MS,
  other,
  ROOM_SIZE,
  scoreRulings,
  TEAM_SIZE,
  teams,
} from "../../lib/room/types";

export class RoomError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}

export function check(
  value: unknown,
  message: string,
  status = 409,
): asserts value {
  if (!value) throw new RoomError(message, status);
}

// Keep public state separate from the packet and member credentials. Only
// snapshot() creates data that can be sent to a browser.
export interface Room {
  state: Common;
  members: Member[];
  keys: Record<string, string>;
  entrants: { id: string; name: string }[];
  requests: string[];
  deck: Round[];
  previous: string[];
  // One completed match for a player who missed the final sync before
  // a rematch. Keep each question only once, even for a large group.
  recent?: {
    match: string;
    competition: Competition;
    history: View["history"];
  };
  history: Result[];
  rulings: Ruling[];
  reason: Result["reason"] | null;
  messages: Message[];
  alerts: VoiceAlert[];
  starter: boolean;
}

export function newRoom(
  code: string,
  creator: Member,
  key: string,
  rules: Rules,
  starter: boolean,
): Room {
  const state: Common = {
    code,
    host: creator.id,
    rules,
    locked: false,
    captains: { A: null, B: null },
    phase: "lobby",
    match: "",
    turn: 0,
    index: 0,
    earned: false,
    tieBreak: false,
    twoTeams: false,
    target: null,
    buzz: null,
    bonusPlayer: null,
    lockedOut: [],
    finalists: [],
    started: 0,
    readEnd: null,
    deadline: null,
    paused: null,
    half: 1,
    halfEnd: null,
    adjustments: [],
    challenge: null,
    denied: { A: 0, B: 0 },
    replacementFor: null,
    bonusBegan: null,
    recognizedAt: null,
  };
  const room: Room = {
    state,
    members: [creator],
    entrants: [],
    keys: { [creator.id]: key },
    requests: [],
    deck: [],
    previous: [],
    history: [],
    rulings: [],
    reason: null,
    messages: [],
    alerts: [],
    starter,
  };
  creator.seat = rules.moderated
    ? "watch"
    : rules.competition === "individual"
      ? "play"
      : "A";
  creator.ready = true;
  setCaptains(room);
  return room;
}

export function isOnline(player: Member, now: number) {
  return now - player.lastSeen < OFFLINE_MS;
}

export function member(room: Room, id: string) {
  const player = room.members.find((p) => p.id === id);
  check(player, "This player is no longer in the room.", 404);
  return player;
}

export function onTeam(room: Room, team: Team) {
  return room.members.filter((p) => p.seat === team);
}

export function setCaptains(room: Room) {
  for (const team of teams) {
    const players = onTeam(room, team);
    const captains = room.state.captains;
    if (!players.some((p) => p.id === captains[team]))
      captains[team] = players[0]?.id ?? null;
  }
}

export function join(room: Room, player: Member, key: string, watch: boolean) {
  check(!room.state.locked, "This room is locked. Ask the host to unlock it.");
  check(room.members.length < ROOM_SIZE, "This room is full.");
  check(
    !room.members.some(
      (p) => p.name.toLowerCase() === player.name.toLowerCase(),
    ),
    "That name is taken. Pick a different name or rejoin with your saved seat.",
  );
  check(
    !room.entrants.some(
      (p) => p.name.toLowerCase() === player.name.toLowerCase(),
    ),
    "That name is reserved on the score sheet. Use a different name.",
  );
  const a = onTeam(room, "A").length,
    b = onTeam(room, "B").length;
  if (
    !watch &&
    room.state.phase === "lobby" &&
    room.state.rules.competition === "individual"
  ) {
    player.seat = "play";
  } else if (
    !watch &&
    room.state.phase === "lobby" &&
    Math.min(a, b) < TEAM_SIZE
  ) {
    player.seat = a <= b ? "A" : "B";
  } else player.seat = "watch";
  room.keys[player.id] = key;
  room.members.push(player);
  setCaptains(room);
}

export function current(
  room: Room,
  index = room.state.index,
  earned = room.state.earned,
) {
  const pair = room.deck[index];
  const q = earned ? pair?.bonus : pair?.first;
  check(q, "Question unavailable. Return to the lobby and start another set.");
  return q;
}

export function completedQuestions(room: Room): View["history"] {
  return room.history.map((row) => ({
    ...row,
    question: current(
      room,
      row.index,
      row.bonus && !room.deck[row.index]?.first.bonus,
    ),
  }));
}

export function scores(room: Room) {
  const score = { A: 0, B: 0 };
  for (const row of room.history) scoreRulings(row.rulings, row.bonus, score);
  if (room.rulings.length)
    scoreRulings(room.rulings, current(room).bonus, score);
  for (const edit of room.state.adjustments)
    if (edit.team) score[edit.team] += edit.delta;
  return score;
}

export function standings(room: Room) {
  if (room.state.rules.competition !== "individual") return [];
  const totals = new Map<string, Standing>();
  for (const entrant of room.entrants)
    totals.set(entrant.id, { ...entrant, score: 0 });
  function add(id: string, amount: number) {
    const entry = totals.get(id);
    if (entry) entry.score += amount;
  }
  function tally(rulings: Ruling[], bonus: boolean) {
    for (const r of rulings)
      add(r.id, r.correct ? points({ bonus }) : r.penalty ? -4 : 0);
  }
  for (const row of room.history) tally(row.rulings, row.bonus);
  if (room.rulings.length) tally(room.rulings, current(room).bonus);
  for (const edit of room.state.adjustments)
    if (edit.player) add(edit.player, edit.delta);
  return [...totals.values()].sort(
    (a, b) => b.score - a.score || a.name.localeCompare(b.name),
  );
}

export function leaders(room: Room) {
  const table = standings(room);
  return table.filter((p) => p.score === table[0]?.score).map((p) => p.id);
}

export function upcoming(room: Room, now: number) {
  const s = room.state;
  if (s.phase !== "review") return "question";
  const winner = nextBonus(room.rulings);
  if (s.tieBreak && s.rules.competition === "individual" && winner)
    return "finish";
  if (
    !s.earned &&
    room.deck[s.index]?.bonus &&
    winner &&
    (winner.team
      ? onTeam(room, winner.team).length
      : room.members.some((p) => p.id === winner.id && p.seat === "play"))
  )
    return "bonus";
  if (s.index + 1 >= room.deck.length) return "finish";
  if (s.halfEnd !== null && (s.paused ?? s.challenge?.at ?? now) >= s.halfEnd)
    return s.half === 1 ? "halftime" : "finish";
  return "question";
}

export function makeAdjustment(room: Room, adjustment: Adjustment) {
  check(
    room.state.adjustments.length < 100,
    "Too many score changes in this match.",
  );
  room.state.adjustments.push(adjustment);
}

export function activeOpponent(room: Room, team: Team) {
  return onTeam(room, other(team)).length > 0;
}
