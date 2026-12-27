import type { Question } from "../../lib/questions";
import type { Buzz, Result, Round, Ruling, Team } from "../../lib/room/types";
import type { Room } from "./state";
import { readingLength } from "../../lib/questions";
import { readingMode, readingSpeed } from "../../lib/reading";
import {
  audioRoom,
  needsRecording,
  nextBonus,
  onFloor,
  other,
  teams,
} from "../../lib/room/types";
import {
  activeOpponent,
  check,
  current,
  isOnline,
  leaders,
  member,
  onTeam,
  scores,
  upcoming,
} from "./state";

function startReading(
  room: Room,
  question: Question,
  now: number,
  reread = true,
) {
  const s = room.state;
  const rules = s.rules;
  s.phase = question.bonus ? "answer" : "open";
  s.buzz = null;
  s.bonusBegan = null;
  s.recognizedAt = null;
  room.alerts = [];
  s.repeat = undefined;
  // Audio clocks start only after the recording exists. A late miss
  // reopens the floor without rereading, including in audio-only rooms.
  const pending = rules.moderated || audioRoom(s);
  s.started = now + (!pending && reread ? 800 : 0);
  s.readEnd = !reread
    ? s.started
    : pending
      ? null
      : s.started +
        (readingMode(rules) === "words"
          ? Math.ceil((readingLength(question) * 60000) / readingSpeed(rules))
          : 0);
  s.deadline =
    s.readEnd === null
      ? null
      : s.readEnd +
        1000 * (question.bonus ? rules.bonusSeconds : rules.buzzSeconds);
  s.turn++;
  s.recordingTurn = audioRoom(s) && reread ? s.turn : undefined;
}

// A single server timestamp gives all listeners a short buffering window.
// Reconnecting players join at the current position in the same recording.
export function scheduleRecording(room: Room, now: number, duration: number) {
  const s = room.state;
  check(needsRecording(s) && !s.paused, "The room has moved on.");
  if (s.halfEnd !== null) s.halfEnd += Math.max(0, now - s.started);
  s.started = now + 1300;
  s.readEnd = s.started + duration;
  s.deadline =
    s.readEnd +
    (s.repeat?.remaining ??
      1000 *
        (current(room).bonus ? s.rules.bonusSeconds : s.rules.buzzSeconds));
}

function bonusElapsed(s: Room["state"], now: number) {
  if (s.repeat) return s.repeat.elapsed + Math.max(0, now - (s.readEnd ?? now));
  return Math.max(0, now - s.started);
}

export function repeatBonus(room: Room, now: number) {
  const s = room.state;
  check(
    current(room).bonus && s.deadline !== null && now < s.deadline,
    "Bonus time is up.",
  );
  const duration = s.readEnd === null ? 0 : s.readEnd - s.started;
  s.repeat = { remaining: s.deadline - now, elapsed: bonusElapsed(s, now) };
  s.started = now;
  s.deadline = s.readEnd = null;
  s.turn++;
  // The server already measured the original WAV. Schedule from its
  // duration immediately, so no player has to download it a second time.
  if (audioRoom(s) && duration > 0) scheduleRecording(room, now, duration);
}

// If no spectator can replace a disconnected reader, the playing host
// switches to automatic reading. A recognized player keeps the floor.
export function switchToAutomatic(room: Room, now: number) {
  const s = room.state;
  room.alerts = [];
  s.rules = { ...s.rules, moderated: false, blurtChecks: false };
  const at = s.paused ?? now;
  if (s.phase === "answer" && s.buzz) {
    s.readEnd = s.buzz.at;
    s.deadline = at + s.rules.answerSeconds * 1000;
    s.turn++;
  } else if (s.phase === "open" || s.phase === "answer") {
    startReading(room, current(room), at);
  } else {
    s.turn++;
  }
}

function openQuestion(room: Room, now: number, winner?: Ruling) {
  const s = room.state;
  s.target = winner?.team ?? null;
  s.bonusPlayer = winner && !winner.team ? winner.id : null;
  s.lockedOut = [];
  s.earned = !!winner;
  s.challenge = null;
  room.messages = [];
  room.alerts = [];
  room.rulings = [];
  room.reason = null;
  const question = current(room);
  // In bonus-only drills captains alternate. A single team can run the whole packet.
  if (!question.bonus && s.replacementFor) {
    if (onTeam(room, s.replacementFor).length) s.target = s.replacementFor;
    s.replacementFor = null;
  }
  if (question.bonus && !winner && s.rules.competition === "individual") {
    const players = room.members.filter((p) => p.seat === "play");
    const retry = room.deck[s.index]?.retryPlayer;
    s.bonusPlayer =
      players.find((p) => p.id === retry)?.id ??
      players[s.index % players.length]?.id ??
      null;
  } else if (question.bonus && !winner) {
    const team =
      room.deck[s.index]?.retryTeam ?? (s.index % 2 === 0 ? "A" : "B");
    s.target = onTeam(room, team).length ? team : other(team);
  }
  startReading(room, question, now);
}

export function startMatch(
  room: Room,
  deck: Round[],
  now: number,
  match: string,
  tieBreak: boolean,
) {
  const s = room.state;
  check(
    deck.length,
    "No usable questions match these filters. Try more topics or another format.",
  );
  if (tieBreak) {
    if (s.rules.competition === "individual") {
      s.finalists = leaders(room);
      check(s.finalists.length >= 2, "Only a tied match can go to a tiebreak.");
    } else {
      const score = scores(room);
      check(score.A === score.B, "Only a tied match can go to a tiebreak.");
    }
    s.index = room.deck.length;
    room.deck.push(...deck);
  } else {
    s.twoTeams = teams.every((t) => onTeam(room, t).length > 0);
    room.deck = [...deck];
    room.history = [];
    room.entrants = room.members
      .filter((p) => p.seat === "play")
      .map(({ id, name }) => ({ id, name }));
    s.finalists = [];
    s.index = 0;
    s.match = match;
    s.adjustments = [];
    s.denied = { A: 0, B: 0 };
    s.half = 1;
  }
  s.replacementFor = null;
  s.tieBreak = tieBreak;
  s.paused = null;
  s.halfEnd =
    s.rules.halfMinutes && !tieBreak ? now + s.rules.halfMinutes * 60000 : null;
  openQuestion(room, now);
}

function review(room: Room, reason: Result["reason"]) {
  const s = room.state;
  room.reason = reason;
  room.messages = [];
  room.alerts = [];
  s.phase = "review";
  s.repeat = undefined;
  s.buzz = null;
  s.target = null;
  s.bonusPlayer = null;
  s.deadline = null;
  s.readEnd = null;
  s.challenge = null;
  s.turn++;
}

export function settleChallenge(room: Room, now: number, denied = false) {
  const s = room.state;
  if (!s.challenge) return;
  if (s.halfEnd !== null) s.halfEnd += now - s.challenge.at;
  if (denied) {
    const id = s.challenge.team ?? s.challenge.id;
    s.denied[id] = (s.denied[id] ?? 0) + 1;
  }
  s.challenge = null;
}

export function voidQuestion(room: Room, now: number) {
  settleChallenge(room, now);
  room.state.replacementFor = null;
  room.rulings = [];
  review(room, "void");
}

function bonusCaptain(room: Room, now: number): Buzz | undefined {
  const s = room.state;
  const id = s.bonusPlayer ?? (s.target && s.captains[s.target]);
  if (!id) return;
  const captain = member(room, id);
  const at = s.bonusBegan ?? now;
  return {
    team: s.target,
    id,
    name: captain.name,
    at,
    early: false,
    ...(s.rules.moderated ? {} : { reading: readingMode(s.rules) }),
    elapsed: bonusElapsed(s, at),
  };
}

function chargePenalty(room: Room, team: Team | null) {
  return team ? activeOpponent(room, team) : !room.state.tieBreak;
}

export function judge(
  room: Room,
  now: number,
  options: {
    correct: boolean;
    response?: string;
    timeout?: boolean;
    blurt?: boolean;
  },
) {
  const s = room.state;
  const q = current(room);
  check(s.phase === "answer", "There isn’t an answer to judge.");
  const buzz = s.buzz ?? bonusCaptain(room, now);
  if (!buzz) {
    review(room, "time");
    return;
  }
  const penalty =
    !q.bonus &&
    !options.correct &&
    chargePenalty(room, buzz.team) &&
    buzz.early &&
    s.rules.interrupts;
  room.rulings.push({
    ...buzz,
    correct: options.correct,
    response: options.response ?? "",
    penalty,
    timeout: !!options.timeout,
    blurt: options.blurt,
    judgedAt: now,
  });
  if (!q.bonus && !options.correct) {
    s.lockedOut.push(buzz.id);
    if (!buzz.team) {
      if (room.members.some((p) => onFloor(s, p) && isOnline(p, now))) {
        startReading(room, q, now, buzz.early);
        return;
      }
    } else if (!s.target && activeOpponent(room, buzz.team)) {
      s.target = other(buzz.team);
      startReading(room, q, now, buzz.early);
      return;
    }
  }
  review(room, options.timeout ? "time" : "answered");
}

// Advance on a server deadline even if the client who had the floor disappeared.
// Every read and write passes through this before accepting player input.
export function expire(room: Room, now: number) {
  const s = room.state;
  if (s.paused !== null || s.deadline === null || now < s.deadline)
    return false;
  if (s.phase === "open") review(room, "time");
  else if (s.phase === "answer")
    judge(room, s.deadline, { correct: false, timeout: true });
  else return false;
  return true;
}

export function revise(room: Room, index: number, now: number) {
  const ruling = room.rulings[index];
  check(ruling, "This ruling is unavailable.");
  const s = room.state;
  if (ruling.correct) {
    // Everyone has seen the key in review. An eligible opponent must get
    // the next toss-up exclusively instead of playing an exposed rebound.
    if (
      ruling.team &&
      !current(room).bonus &&
      index === 0 &&
      activeOpponent(room, ruling.team)
    ) {
      s.replacementFor = other(ruling.team);
    }
    ruling.correct = false;
    ruling.penalty =
      !current(room).bonus &&
      ruling.early &&
      s.rules.interrupts &&
      chargePenalty(room, ruling.team);
  } else {
    if (
      s.halfEnd !== null &&
      s.challenge &&
      index === 0 &&
      room.rulings.length > 1
    ) {
      s.halfEnd += Math.max(0, s.challenge.at - ruling.judgedAt);
    }
    s.replacementFor = null;
    ruling.correct = true;
    ruling.penalty = false;
    ruling.timeout = false;
    ruling.blurt = false;
    // An accepted first answer cancels any rebound and its score.
    room.rulings.splice(index + 1);
  }
  room.reason = "answered";
  settleChallenge(room, now);
  s.turn++;
}

function commitResult(room: Room) {
  room.history.push({
    index: room.state.index,
    bonus: current(room).bonus,
    reason: room.reason ?? "void",
    rulings: room.rulings,
  });
  room.rulings = [];
  room.reason = null;
  room.state.challenge = null;
}

export function finish(room: Room) {
  const s = room.state;
  if (s.phase === "review") commitResult(room);
  room.messages = [];
  room.alerts = [];
  room.rulings = [];
  room.reason = null;
  // Drop unused questions so a tiebreak can use them, and the numbers
  // on the score sheet follow the actual rounds played.
  room.deck.length = Math.min(
    room.deck.length,
    s.index + Number(s.phase !== "halftime"),
  );
  s.phase = "finished";
  s.repeat = undefined;
  s.paused = s.deadline = s.readEnd = s.halfEnd = null;
  s.buzz = s.target = s.bonusPlayer = null;
  s.turn++;
}

export function next(room: Room, now: number) {
  const s = room.state;
  if (s.phase === "halftime") {
    s.half = 2;
    s.halfEnd = now + s.rules.halfMinutes * 60000;
    openQuestion(room, now);
    return;
  }
  check(
    s.phase === "review" && !s.challenge,
    "Resolve any challenge and finish the current question first.",
  );
  const what = upcoming(room, now);
  if (what === "finish") {
    finish(room);
    return;
  }
  const target = nextBonus(room.rulings);
  commitResult(room);
  if (what === "bonus" && target) {
    openQuestion(room, now, target);
    return;
  }
  s.index++;
  if (what === "halftime") {
    s.phase = "halftime";
    s.halfEnd = null;
    s.started = now;
    s.turn++;
    return;
  }
  openQuestion(room, now);
}

export function resumeClock(room: Room, now: number) {
  const s = room.state;
  check(s.paused !== null, "Play has already resumed.");
  const diff = now - s.paused;
  s.paused = null;
  s.started += diff;
  if (s.deadline !== null) s.deadline += diff;
  if (s.readEnd !== null) s.readEnd += diff;
  if (s.bonusBegan !== null) s.bonusBegan += diff;
  if (s.recognizedAt !== null) s.recognizedAt += diff;
  for (const alert of room.alerts) alert.at += diff;
  if (s.halfEnd !== null) s.halfEnd += diff;
  // Keep the buzz timestamp stable for freezing text, and use elapsed for stats.
  if (s.buzz) s.buzz.at += diff;
  s.turn++;
}
