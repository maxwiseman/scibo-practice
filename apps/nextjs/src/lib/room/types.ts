import type { Filters, PromptData, Question } from "../questions";
import type { BuzzPoint, ReadingMode, ReadingSettings } from "../reading";
import { allTopics, points } from "../questions";
import { readingMode } from "../reading";

export type Team = "A" | "B";
export type Seat = Team | "play" | "watch";
export type Competition = "teams" | "individual";
export const isTeam = (seat: Seat): seat is Team =>
  seat === "A" || seat === "B";
export const teams: Team[] = ["A", "B"];
export const other = (team: Team) => (team === "A" ? "B" : "A");
export const OFFLINE_MS = 25000;
export const TEAM_SIZE = 4;
export const ROOM_SIZE = 24;
export const validRoomName = (value: string) => {
  const name = value.trim();
  return name.length > 0 && name.length <= 24 && !/[\p{Cc}\p{Cf}]/u.test(name);
};

export interface Rules extends Filters, ReadingSettings {
  names: Record<Team, string>;
  competition?: Competition;
  moderated: boolean;
  blurtChecks?: boolean;
  count: number;
  buzzSeconds: number;
  answerSeconds: number;
  bonusSeconds: number;
  halfMinutes: number;
  interrupts: boolean;
}

export const defaultRules: Rules = {
  names: { A: "Team A", B: "Team B" },
  competition: "teams",
  moderated: false,
  blurtChecks: false,
  count: 10,
  speed: 180,
  buzzSeconds: 5,
  answerSeconds: 10,
  bonusSeconds: 20,
  halfMinutes: 0,
  interrupts: true,
  topics: allTopics,
  format: "both",
  kind: "both",
};

export function forCompetition(rules: Rules, competition: Competition): Rules {
  return {
    ...rules,
    competition,
    kind: competition === "individual" ? "tossup" : "both",
    interrupts: competition === "teams",
  };
}

export interface Member {
  id: string;
  name: string;
  seat: Seat;
  ready: boolean;
  lastSeen: number;
}

export type Phase =
  | "lobby"
  | "open"
  | "answer"
  | "review"
  | "halftime"
  | "finished";

export interface Buzz {
  point?: BuzzPoint;
  /** Only automatic readings have a known presentation. A moderator can
   * hand off to automatic play between a buzz and the final ruling. */
  reading?: ReadingMode;
  id: string;
  team: Team | null;
  name: string;
  at: number;
  early: boolean;
  elapsed: number;
}

export interface VoiceAlert {
  id: string;
  name: string;
  team: Team | null;
  at: number;
  early: boolean;
  stage: "beforeBuzz" | "beforeRecognition";
  dismissed?: boolean;
}

export interface Ruling extends Buzz {
  response: string;
  correct: boolean;
  penalty: boolean;
  timeout: boolean;
  blurt?: boolean;
  judgedAt: number;
}

export interface Result {
  /** Older snapshots stored one reading mode for the whole turn. */
  reading?: ReadingMode;
  index: number;
  bonus: boolean;
  rulings: Ruling[];
  reason: "answered" | "time" | "void";
}

export interface Standing {
  id: string;
  name: string;
  score: number;
}

export interface Adjustment {
  team: Team | null;
  player?: string;
  delta: number;
  label: string;
  index: number;
}

export interface Message {
  name: string;
  text: string;
}

export interface Round {
  first: Question;
  bonus?: Question;
  retryTeam?: Team;
  retryPlayer?: string;
}

export interface Challenge {
  id: string;
  team: Team | null;
  name: string;
  at: number;
  note: string;
}

export const CHALLENGE_LIMIT = 2;
export interface Common {
  code: string;
  host: string;
  rules: Rules;
  locked: boolean;
  captains: Record<Team, string | null>;
  phase: Phase;
  match: string;
  /** Only counts are public. Review packets stay on the server. */
  reviewSet?: { tossups: number; bonuses: number };
  turn: number;
  index: number;
  earned: boolean;
  tieBreak: boolean;
  twoTeams: boolean;
  target: Team | null;
  bonusPlayer: string | null;
  lockedOut: string[];
  finalists: string[];
  buzz: Buzz | null;
  started: number;
  readEnd: number | null;
  /** The original audio turn stays the same across a pause or a bonus reread. */
  recordingTurn?: number;
  repeat?: { remaining: number; elapsed: number };
  deadline: number | null;
  paused: number | null;
  half: 1 | 2;
  halfEnd: number | null;
  adjustments: Adjustment[];
  challenge: Challenge | null;
  denied: Record<string, number>;
  replacementFor: Team | null;
  bonusBegan: number | null;
  recognizedAt: number | null;
}

/** Shared by the UI and server. Live answers and player credentials are never in this type. */
export interface View extends Common {
  version: number;
  now: number;
  me: string;
  members: Member[];
  count: number;
  scores: Record<Team, number>;
  standings: Standing[];
  prompt: PromptData | null;
  solution: Question | null;
  history: (Result & { question: Question })[];
  rulings: Ruling[];
  reason?: Result["reason"];
  upcoming: "bonus" | "question" | "halftime" | "finish";
  messages: Message[];
  alerts: VoiceAlert[];
  starter: boolean;
  onlineHost: boolean;
}

export function isReader(room: Common, id: string) {
  return room.rules.moderated && room.host === id;
}

export function canClaimHost(
  room: Common,
  members: Member[],
  player: Member,
  now: number,
) {
  const online = (p: Member) => now - p.lastSeen < OFFLINE_MS;
  if (
    player.id === room.host ||
    members.some((p) => p.id === room.host && online(p))
  )
    return false;
  // Prefer a substitute reader for spoken play, or a player for automatic play.
  const preferred = (p: Member) =>
    (p.seat === "watch") === room.rules.moderated;
  return preferred(player) || !members.some((p) => preferred(p) && online(p));
}

export function onFloor(room: Common, player: Member) {
  return (
    player.seat !== "watch" &&
    (!room.finalists.length || room.finalists.includes(player.id)) &&
    !room.lockedOut.includes(player.id) &&
    (!room.target || room.target === player.seat)
  );
}

export function audioRoom(s: Common) {
  return !s.rules.moderated && readingMode(s.rules) === "audio";
}

export function needsRecording(s: Common) {
  return (
    audioRoom(s) &&
    (s.phase === "open" || s.phase === "answer") &&
    !s.buzz &&
    s.readEnd === null
  );
}

export function canBuzz(room: Common, player: Member) {
  return (
    room.phase === "open" &&
    !needsRecording(room) &&
    !room.paused &&
    onFloor(room, player) &&
    !isReader(room, player.id)
  );
}

export function waitingForRecognition(s: Common) {
  return (
    !!s.rules.blurtChecks &&
    s.rules.moderated &&
    s.phase === "answer" &&
    !!s.buzz &&
    s.recognizedAt === null
  );
}

export function canFlag(s: Common, player: Member) {
  if (
    !s.rules.blurtChecks ||
    !s.rules.moderated ||
    player.seat === "watch" ||
    s.paused !== null
  )
    return false;
  return (
    canBuzz(s, player) || (waitingForRecognition(s) && s.buzz?.id === player.id)
  );
}

export function canAnswer(room: Common, player: Member, now = Date.now()) {
  if (
    room.phase !== "answer" ||
    room.paused ||
    room.rules.moderated ||
    player.seat === "watch"
  )
    return false;
  if (room.buzz) return room.buzz.id === player.id;
  if (audioRoom(room) && (room.readEnd === null || now < room.readEnd))
    return false;
  if (player.seat === "play") return room.bonusPlayer === player.id;
  return (
    room.target === player.seat && room.captains[player.seat] === player.id
  );
}

export function canRepeat(s: Common, player: Member, now: number) {
  return (
    s.phase === "answer" &&
    !s.buzz &&
    !s.paused &&
    s.bonusBegan === null &&
    s.readEnd !== null &&
    now >= s.readEnd &&
    s.deadline !== null &&
    now < s.deadline &&
    (isReader(s, player.id) || (audioRoom(s) && canAnswer(s, player, now)))
  );
}

export function scoreRulings(
  rulings: Ruling[],
  bonus: boolean,
  scores = { A: 0, B: 0 },
) {
  for (const ruling of rulings) {
    if (!ruling.team) continue;
    if (ruling.correct) scores[ruling.team] += points({ bonus });
    else if (ruling.penalty) scores[other(ruling.team)] += 4;
  }
  return scores;
}

export function nextBonus(rulings: Ruling[]) {
  return rulings.find((r) => r.correct);
}
