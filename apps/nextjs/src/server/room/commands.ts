import type { Command } from "../../lib/room/protocol";
import type { Member, Round } from "../../lib/room/types";
import type { Room } from "./state";
import { isCorrect } from "../../lib/grading";
import { buzzPoint, readingMode } from "../../lib/reading";
import { reviewRounds } from "../../lib/room/results";
import {
  canAnswer,
  canBuzz,
  canClaimHost,
  canFlag,
  canRepeat,
  CHALLENGE_LIMIT,
  isReader,
  isTeam,
  TEAM_SIZE,
  teams,
  waitingForRecognition,
} from "../../lib/room/types";
import {
  finish,
  judge,
  next,
  repeatBonus,
  resumeClock,
  revise,
  settleChallenge,
  startMatch,
  switchToAutomatic,
  voidQuestion,
} from "./match";
import {
  check,
  completedQuestions,
  current,
  isOnline,
  leaders,
  makeAdjustment,
  member,
  onTeam,
  setCaptains,
} from "./state";

function transfer(room: Room, to: Member, now: number, recovery = false) {
  if (
    room.state.rules.moderated &&
    (room.state.phase === "open" || room.state.phase === "answer")
  ) {
    // The previous reader has seen the solution and may not be subbed in.
    room.state.lockedOut.push(room.state.host);
  }
  if (recovery && room.state.rules.moderated && to.seat !== "watch")
    switchToAutomatic(room, now);
  room.state.host = to.id;
  if (room.state.rules.moderated) to.seat = "watch";
  to.ready = true;
  setCaptains(room);
}

function remove(room: Room, player: Member, now: number) {
  const s = room.state;
  if (s.buzz?.id === player.id)
    judge(room, s.paused ?? now, { correct: false, timeout: true });
  room.members = room.members.filter((p) => p.id !== player.id);
  delete room.keys[player.id];
  room.alerts = room.alerts.filter((a) => a.id !== player.id);
  setCaptains(room);
  if (!room.members.length) return;
  if (s.host === player.id) {
    const online = room.members.filter((p) => isOnline(p, now));
    const successor =
      online.find((p) => (p.seat === "watch") === s.rules.moderated) ??
      online[0] ??
      room.members[0];
    if (successor) transfer(room, successor, now, true);
  }
  if (
    s.phase === "answer" &&
    !s.buzz &&
    (s.bonusPlayer === player.id || (s.target && !s.captains[s.target]))
  ) {
    voidQuestion(room, now);
  }
  if (
    room.members.every((p) => p.seat === "watch") &&
    s.phase !== "lobby" &&
    s.phase !== "finished"
  )
    finish(room);
}

function requireHost(room: Room, me: Member) {
  check(me.id === room.state.host, "Only the host can do that.", 403);
}

// Check before querying the bank, and again when applying the command.
// A slow packet load must never start a match after control has changed.
export function mayStart(
  room: Room,
  me: Member,
  tieBreak: boolean,
  now: number,
) {
  requireHost(room, me);
  const s = room.state;
  check(
    s.phase === (tieBreak ? "finished" : "lobby"),
    "The room has already moved on.",
  );
  const tied =
    tieBreak && s.rules.competition === "individual" ? leaders(room) : null;
  const players = room.members.filter(
    (p) => p.seat !== "watch" && (!tied || tied.includes(p.id)),
  );
  check(
    players.some((p) => isOnline(p, now)),
    "At least one player must be seated.",
  );
  check(
    players.every((p) => isOnline(p, now) && p.ready),
    "Everyone playing needs to be online and ready.",
  );
  if (tieBreak) {
    check(
      room.deck.length < 60 &&
        (tied
          ? tied.length >= 2 && tied.length === players.length
          : teams.every((t) => onTeam(room, t).length)),
      "Tied leaders must be present for a tiebreak.",
    );
  }
}

export function applyCommand(
  room: Room,
  me: Member,
  cmd: Command,
  now: number,
  deck: Round[] = [],
  match = "",
) {
  const s = room.state;
  const setup = s.phase === "lobby";
  const reviewing = s.phase === "review";
  const live = s.phase === "open" || s.phase === "answer";
  const manager = s.host === me.id;
  const lineup =
    setup || s.phase === "halftime" || reviewing || s.paused !== null;
  const participating = me.seat !== "watch";

  switch (cmd.action) {
    case "leave":
      remove(room, me, now);
      return;
    case "claim": {
      check(
        canClaimHost(s, room.members, me, now),
        "The host is still connected or another player has priority.",
      );
      transfer(room, me, now, true);
      return;
    }
    case "ready":
      check(
        setup && participating,
        "Only seated players in the lobby can change readiness.",
      );
      me.ready = cmd.value;
      return;
    case "seat": {
      check(
        lineup && (manager || (setup && !s.locked && cmd.id === me.id)),
        "The host controls the lineup during play.",
        403,
      );
      const target = member(room, cmd.id);
      check(
        !isReader(room.state, target.id),
        "The moderator must remain off both teams.",
      );
      if (target.seat === cmd.seat) return;
      check(
        !live || cmd.seat === "watch" || !s.lockedOut.includes(target.id),
        "Wait until the next question to bring this player in.",
      );
      check(
        s.buzz?.id !== target.id,
        "Wait for the player’s answer before changing seats.",
      );
      if (cmd.seat !== "watch")
        check(
          (cmd.seat === "play") === (s.rules.competition === "individual"),
          "Choose a valid seat.",
        );
      if (isTeam(cmd.seat))
        check(
          onTeam(room, cmd.seat).length < TEAM_SIZE,
          "That team already has four players.",
        );
      check(target.id !== s.bonusPlayer, "Wait for the bonus answer.");
      if (
        cmd.seat === "play" &&
        !setup &&
        !room.entrants.some((p) => p.id === cmd.id)
      ) {
        check(!s.tieBreak && !live, "Add players between questions.");
        room.entrants.push({ id: target.id, name: target.name });
      }
      target.seat = cmd.seat;
      room.alerts = room.alerts.filter((a) => a.id !== target.id);
      target.ready = !setup || target.id === s.host;
      setCaptains(room);
      if (!setup && !s.twoTeams)
        s.twoTeams = teams.every((t) => onTeam(room, t).length > 0);
      if (!setup)
        check(
          room.members.some((p) => p.seat !== "watch"),
          "Leave at least one player on the field.",
        );
      if (s.target && live)
        check(s.captains[s.target], "Assign a substitute to that team first.");
      return;
    }
    case "captain": {
      requireHost(room, me);
      const target = member(room, cmd.id);
      check(
        isTeam(target.seat) && (lineup || (s.phase === "answer" && !s.buzz)),
        "Only a seated player can captain a team.",
      );
      s.captains[target.seat] = target.id;
      return;
    }
    case "buzz":
      check(canBuzz(s, me) && me.seat !== "watch", "The buzzer is locked.");
      check(now >= s.started, "Wait for the reading to start.");
      room.alerts = room.alerts.filter((alert) => alert.id === me.id);
      s.buzz = {
        id: me.id,
        name: me.name,
        team: isTeam(me.seat) ? me.seat : null,
        at: now,
        elapsed: now - s.started,
        ...(s.rules.moderated ? {} : { reading: readingMode(s.rules) }),
        point: s.rules.moderated
          ? { ms: now - s.started }
          : buzzPoint(
              current(room),
              s.rules,
              now - s.started,
              s.readEnd !== null && now < s.readEnd,
            ),
        early: s.readEnd === null || now < s.readEnd,
      };
      s.phase = "answer";
      // An oral ruling belongs to the reader, who can call a stall.
      s.deadline = s.rules.moderated
        ? null
        : now + s.rules.answerSeconds * 1000;
      s.turn++;
      return;
    case "activity": {
      check(
        canFlag(s, me) && me.seat !== "watch",
        "Voice checks aren’t active for this player.",
      );
      const stage = s.buzz ? "beforeRecognition" : "beforeBuzz";
      if (room.alerts.some((a) => a.id === me.id && a.stage === stage)) return;
      // The client can only flag itself. Identity, time, and eligibility
      // are determined here. A flag can never decide a ruling.
      room.alerts.push({
        id: me.id,
        name: me.name,
        team: isTeam(me.seat) ? me.seat : null,
        at: now,
        stage,
        early: s.buzz?.early ?? (s.readEnd === null || now < s.readEnd),
      });
      return;
    }
    case "repeat":
      check(
        canRepeat(s, me, now),
        "Only the bonus answerer or moderator can repeat a completed bonus.",
        403,
      );
      repeatBonus(room, now);
      return;
    case "submit": {
      check(
        canAnswer(s, me, now) && now >= s.started,
        "Only the recognized player or bonus captain can answer.",
        403,
      );
      const question = current(room);
      check(
        question.type === "shortAnswer" ||
          s.buzz?.early === true ||
          question.choices.some((c) => c.letter === cmd.response.toUpperCase()),
        "Select one of the answer choices.",
      );
      judge(room, now, {
        correct: isCorrect(question, cmd.response),
        response: cmd.response,
      });
      return;
    }
    case "message":
      check(
        s.phase === "answer" && !s.buzz && !s.paused && s.target === me.seat,
        "Only the team discussing a bonus may send suggestions.",
        403,
      );
      check(room.messages.length < 60, "This bonus discussion is full.");
      room.messages.push({ name: me.name, text: cmd.text });
      return;
    case "challenge":
      check(
        reviewing &&
          participating &&
          !s.challenge &&
          room.reason !== "void" &&
          !s.paused,
        "Challenges are available during answer review.",
      );
      check(
        (s.denied[isTeam(me.seat) ? me.seat : me.id] ?? 0) < CHALLENGE_LIMIT,
        "No challenges left.",
      );
      s.challenge = {
        id: me.id,
        team: isTeam(me.seat) ? me.seat : null,
        name: me.name,
        at: now,
        note: "",
      };
      return;
    case "explain":
      check(
        reviewing && s.challenge?.id === me.id && !s.challenge.note,
        "Only the challenger can add a note.",
      );
      s.challenge.note = cmd.note;
      return;
    default:
      requireHost(room, me);
  }

  switch (cmd.action) {
    case "lock":
      s.locked = cmd.value;
      return;
    case "host": {
      const target = member(room, cmd.id);
      check(
        target.id !== me.id && isOnline(target, now),
        "Choose a connected teammate.",
      );
      check(
        !s.rules.moderated || setup || target.seat === "watch",
        "Transfer moderation to a spectator.",
      );
      transfer(room, target, now);
      return;
    }
    case "remove":
      check(cmd.id !== me.id, "Use Leave room to leave.");
      remove(room, member(room, cmd.id), now);
      return;
    case "cancelReview":
      check(setup && s.reviewSet, "No shared review is waiting.");
      s.reviewSet = undefined;
      for (const p of room.members) p.ready = p.id === s.host;
      s.turn++;
      return;
    case "settings":
      check(setup && !s.reviewSet, "Change settings in the regular lobby.");
      if (!cmd.rules.moderated && s.rules.moderated) {
        me.seat =
          onTeam(room, "A").length < TEAM_SIZE
            ? "A"
            : onTeam(room, "B").length < TEAM_SIZE
              ? "B"
              : "watch";
      } else if (cmd.rules.moderated) me.seat = "watch";
      if (cmd.rules.competition === "individual") {
        for (const p of room.members) if (p.seat !== "watch") p.seat = "play";
      } else if (s.rules.competition === "individual") {
        room.members
          .filter((p) => p.seat !== "watch")
          .forEach((p, i) => {
            p.seat = i >= TEAM_SIZE * 2 ? "watch" : i % 2 ? "B" : "A";
          });
      }
      s.rules = cmd.rules;
      for (const player of room.members) player.ready = player.id === me.id;
      setCaptains(room);
      s.turn++;
      return;
    case "balance":
      check(
        setup && s.rules.competition !== "individual",
        "Balance teams in the lobby.",
      );
      room.members
        .filter((p) => p.seat !== "watch")
        .forEach((p, i) => {
          p.seat = i % 2 ? "B" : "A";
          p.ready = p.id === s.host;
        });
      setCaptains(room);
      return;
    case "start":
    case "tieBreak":
      mayStart(room, me, cmd.action === "tieBreak", now);
      if (s.reviewSet) {
        check(
          cmd.action === "start" && room.recent,
          "This practice set is complete.",
        );
        deck = reviewRounds(room.recent.history);
      }
      startMatch(room, deck, now, match, cmd.action === "tieBreak");
      return;
    case "pause":
      check(
        (live || reviewing) && !s.paused && !s.challenge,
        "Only an active match can be paused.",
      );
      s.paused = now;
      s.turn++;
      return;
    case "resume":
      resumeClock(room, now);
      return;
    case "finish":
      check(
        !setup && s.phase !== "finished" && !s.challenge,
        "Finish any pending challenge before ending the match.",
      );
      finish(room);
      return;
    case "practiceTogether":
    case "lobby": {
      check(s.phase === "finished", "Finish the current match first.");
      const history = completedQuestions(room);
      if (cmd.action === "practiceTogether") {
        const rounds = reviewRounds(history);
        check(rounds.length, "No unanswered questions to practice together.");
        const bonuses = rounds.filter((r) => r.first.bonus).length;
        s.reviewSet = { bonuses, tossups: rounds.length - bonuses };
      } else s.reviewSet = undefined;
      room.recent = {
        match: s.match,
        competition: s.rules.competition ?? "teams",
        history,
      };
      room.previous = [
        ...room.deck.map((d) => d.first.id),
        ...room.previous,
      ].slice(0, 120);
      room.deck = [];
      room.history = [];
      room.entrants = [];
      s.bonusPlayer = null;
      s.lockedOut = [];
      s.finalists = [];
      s.adjustments = [];
      s.match = "";
      s.tieBreak = false;
      s.twoTeams = false;
      s.replacementFor = null;
      s.denied = { A: 0, B: 0 };
      s.phase = "lobby";
      s.index = 0;
      s.earned = false;
      s.turn++;
      for (const p of room.members) p.ready = p.id === s.host;
      return;
    }
    case "adjustPlayer":
    case "adjust":
      check(
        reviewing || s.paused !== null || s.phase === "halftime",
        "Review or pause to edit scores.",
      );
      check(cmd.delta, "Enter a nonzero adjustment.");
      if (cmd.action === "adjustPlayer") {
        check(
          s.rules.competition === "individual" &&
            room.entrants.some((p) => p.id === cmd.id),
          "Unknown player.",
        );
        makeAdjustment(room, {
          index: s.index,
          team: null,
          player: cmd.id,
          delta: cmd.delta,
          label: cmd.label || "Host adjustment",
        });
      } else {
        check(s.rules.competition !== "individual", "Choose a player.");
        makeAdjustment(room, {
          index: s.index,
          team: cmd.team,
          delta: cmd.delta,
          label: cmd.label || "Host adjustment",
        });
      }
      return;
    case "undoAdjustment":
      check(
        (reviewing || s.paused !== null || s.phase === "halftime") &&
          s.adjustments.length,
        "No adjustment available to undo.",
      );
      s.adjustments.pop();
      return;
  }

  check(!s.paused, "Resume the match first.");
  switch (cmd.action) {
    case "read":
      check(
        s.rules.moderated && live && !s.buzz && s.readEnd === null,
        "The reading is already over.",
      );
      s.readEnd = now;
      s.deadline =
        now +
        (s.repeat?.remaining ??
          (s.phase === "open" ? s.rules.buzzSeconds : s.rules.bonusSeconds) *
            1000);
      return;
    case "recognize":
      check(
        waitingForRecognition(s),
        "There’s no player awaiting recognition.",
      );
      s.recognizedAt = now;
      s.turn++;
      return;
    case "dismissAlert":
      for (const alert of room.alerts)
        if (alert.id === cmd.id) alert.dismissed = true;
      return;
    case "manualBlurt": {
      const player = member(room, cmd.id);
      check(
        s.rules.moderated && canBuzz(s, player),
        "Only an eligible player can be called for a blurt during a moderated toss-up.",
      );
      s.buzz = {
        id: player.id,
        name: player.name,
        team: isTeam(player.seat) ? player.seat : null,
        at: now,
        early: s.readEnd === null || now < s.readEnd,
        elapsed: Math.max(0, now - s.started),
      };
      s.phase = "answer";
      judge(room, now, { correct: false, blurt: true });
      return;
    }
    case "callBlurt": {
      const alert = room.alerts.find((a) => a.id === cmd.id && !a.dismissed);
      const player = member(room, cmd.id);
      check(
        s.rules.moderated &&
          alert &&
          (player.seat === "play"
            ? alert.team === null
            : player.seat === alert.team),
        "That alert has ended.",
      );
      check(
        s.buzz ? s.buzz.id === player.id : canBuzz(s, player),
        "That player is no longer eligible.",
      );
      if (!s.buzz || alert.stage === "beforeBuzz") {
        // For an alert followed by a legal buzz, the time of the sound
        // decides whether the reading was interrupted.
        s.buzz = {
          id: alert.id,
          name: alert.name,
          team: alert.team,
          at: alert.at,
          early: alert.early,
          elapsed: Math.max(0, alert.at - s.started),
        };
        s.phase = "answer";
      }
      judge(room, now, { correct: false, blurt: true });
      return;
    }
    case "bonusBegan":
      check(
        s.rules.moderated &&
          s.phase === "answer" &&
          !s.buzz &&
          s.deadline !== null,
        "The bonus clock isn’t running.",
      );
      s.bonusBegan = now;
      s.deadline = null;
      return;
    case "rule":
      check(
        s.rules.moderated && s.phase === "answer",
        "Wait for a buzz or a bonus.",
      );
      check(
        cmd.verdict === "blurt" || !waitingForRecognition(s),
        "Recognize the player first.",
      );
      check(
        cmd.verdict !== "blurt" || s.buzz,
        "Only toss-ups can be ruled a blurt.",
      );
      judge(room, now, {
        correct: cmd.verdict === "correct",
        blurt: cmd.verdict === "blurt",
      });
      return;
    case "dismiss":
      check(reviewing && s.challenge, "That challenge has ended.");
      settleChallenge(room, now, true);
      return;
    case "correct":
      check(reviewing, "That review has ended.");
      revise(room, cmd.ruling, now);
      return;
    case "void":
      check(live || reviewing, "There isn’t a question to void.");
      voidQuestion(room, now);
      return;
    case "next":
      next(room, now);
      return;
  }
}
