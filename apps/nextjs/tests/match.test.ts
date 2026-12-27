import assert from "node:assert/strict";
import { test } from "node:test";

import type { Member, Round, Rules } from "../src/lib/room/types";
import { personalAttempts, reviewRounds } from "../src/lib/room/results";
import {
  canAnswer,
  canBuzz,
  canRepeat,
  defaultRules,
  OFFLINE_MS,
} from "../src/lib/room/types";
import { applyCommand } from "../src/server/room/commands";
import { expire, scheduleRecording } from "../src/server/room/match";
import { current, join, newRoom, scores } from "../src/server/room/state";
import { nextUpdate, snapshot } from "../src/server/room/view";
import { card } from "./fixtures";

function player(id: string): Member {
  return {
    id,
    name: "Player " + id,
    ready: false,
    lastSeen: 1000,
    seat: "watch",
  };
}

const tossup = card("one", { answer: "Secret key" });
const bonus = card("two", { answer: "Bonus answer", bonus: true });
const packet: Round[] = [
  { first: tossup, bonus },
  { first: card("three") },
  { first: card("four") },
];
function lobby(rules: Partial<Rules> = {}) {
  const host = player("host");
  const room = newRoom(
    "ABCDEF",
    host,
    "private-key",
    { ...defaultRules, ...rules },
    false,
  );
  const b = player("b"),
    a = player("a"),
    guest = player("g");
  join(room, b, "token-b", false);
  join(room, a, "token-a", false);
  join(room, guest, "token-guest", true);
  return { room, host, a, b, guest, s: room.state };
}

function match(rules: Partial<Rules> = {}, deck = packet) {
  const state = lobby(rules);
  state.a.ready = state.b.ready = true;
  applyCommand(
    state.room,
    state.host,
    { action: "start" },
    1100,
    deck,
    "first",
  );
  return state;
}

void test("lobby enforces four seats per side, host-only changes, unique names and readiness", () => {
  const { room, host, a, b, s } = lobby();
  assert.equal(a.seat, "A");
  assert.equal(b.seat, "B");
  assert.equal(s.captains.A, host.id);
  assert.throws(
    () => applyCommand(room, host, { action: "start" }, 1100, packet),
    /ready/,
  );
  assert.throws(
    () => applyCommand(room, b, { action: "lock", value: true }, 1100),
    /host/,
  );
  assert.throws(() => join(room, player("B"), "new", false), /taken/);
  applyCommand(room, host, { action: "lock", value: true }, 1100);
  assert.throws(() => join(room, player("c"), "new", false), /locked/);
  assert.throws(() =>
    applyCommand(room, a, { action: "seat", seat: "watch", id: a.id }, 1100),
  );
  applyCommand(room, host, { action: "lock", value: false }, 1100);
  for (let n = 0; n < 5; n++)
    join(room, player("extra" + n), "token-" + n, false);
  const ninth = player("ninth");
  join(room, ninth, "ninth", false);
  assert.equal(ninth.seat, "watch");
  assert.throws(
    () =>
      applyCommand(
        room,
        host,
        { action: "seat", seat: "B", id: ninth.id },
        1100,
      ),
    /four/,
  );
  applyCommand(room, host, { action: "captain", id: a.id }, 1100);
  assert.equal(s.captains.A, a.id);
  applyCommand(room, host, { action: "remove", id: a.id }, 1100);
  assert.equal(s.captains.A, host.id);
  assert.equal(room.keys[a.id], undefined);
});

void test("early miss freezes text, awards 4, locks both teammates out and starts a safe reread", () => {
  const { room, host, a, b, s, guest } = match();
  assert.equal(canBuzz(s, guest), false);
  assert.throws(
    () => applyCommand(room, host, { action: "buzz" }, 1500),
    /start/,
  );
  applyCommand(room, host, { action: "buzz" }, 2100);
  assert.equal(s.buzz?.early, true);
  assert.throws(
    () => applyCommand(room, b, { action: "buzz" }, 2200),
    /locked/,
  );
  assert.throws(
    () =>
      applyCommand(room, a, { action: "submit", response: "Secret key" }, 2300),
    /recognized/,
  );
  const playerView = snapshot(room, a.id, 2, 2650);
  assert.equal(playerView.prompt?.prompt, "What");
  assert.equal(playerView.solution, null);
  assert.ok(
    !/Secret key|Bonus answer|private-key|token-b|explanation/.test(
      JSON.stringify(playerView),
    ),
  );
  applyCommand(room, host, { action: "submit", response: "Wrong" }, 3100);
  assert.equal(s.target, "B");
  assert.equal(canBuzz(s, host) || canBuzz(s, a), false);
  assert.equal(canBuzz(s, b), true);
  assert.deepEqual(scores(room), { A: 0, B: 4 });
  const rebound = snapshot(room, b.id, 3, 3100);
  assert.equal(rebound.rulings[0]?.response, "");
  assert.equal(rebound.solution, null);
  assert.ok((s.readEnd ?? 0) > s.started);
  applyCommand(room, b, { action: "buzz" }, 4500);
  applyCommand(room, b, { action: "submit", response: "secret key" }, 4600);
  const review = snapshot(room, a.id, 4, 4600);
  assert.equal(review.phase, "review");
  assert.equal(review.solution?.answer, tossup.answer);
  assert.equal(review.upcoming, "bonus");
  assert.deepEqual(review.scores, { A: 0, B: 8 });
});

void test("shared review keeps a missed bonus and a dead toss-up, excludes the successful rebound and void, and resets scores", () => {
  const { room, host, s, a, b, guest } = match({ reading: "instant" });
  applyCommand(room, host, { action: "lock", value: true }, 1800);
  applyCommand(room, host, { action: "buzz" }, 2000);
  applyCommand(room, host, { action: "submit", response: "miss" }, 2100);
  applyCommand(room, b, { action: "buzz" }, 2200);
  applyCommand(room, b, { action: "submit", response: tossup.answer }, 2300);
  applyCommand(room, host, { action: "next" }, 2400);
  applyCommand(room, b, { action: "submit", response: "wrong bonus" }, 3300);
  applyCommand(room, host, { action: "next" }, 3400);
  assert.equal(expire(room, 9300), true);
  applyCommand(room, host, { action: "next" }, 9400);
  applyCommand(room, host, { action: "void" }, 9500);
  applyCommand(
    room,
    host,
    { action: "adjust", team: "A", delta: 2, label: "Correction" },
    9600,
  );
  applyCommand(room, host, { action: "next" }, 9700);
  assert.deepEqual(scores(room), { A: 2, B: 4 });
  const end = snapshot(room, host.id, 1, 9750);
  assert.deepEqual(
    reviewRounds(end.history).map((r) => r.first.id),
    ["two", "three"],
  );
  const legacy = end.history.map((row) =>
    row.bonus ? { ...row, reason: "time" as const, rulings: [] } : row,
  );
  assert.equal(reviewRounds(legacy)[0]?.retryTeam, "B");
  assert.throws(
    () => applyCommand(room, b, { action: "practiceTogether" }, 9800),
    /host/,
  );
  applyCommand(room, host, { action: "practiceTogether" }, 9850);
  assert.deepEqual(s.reviewSet, { tossups: 1, bonuses: 1 });
  assert.deepEqual(scores(room), { A: 0, B: 0 });
  assert.equal(s.locked, true);
  assert.deepEqual(s.captains, { A: host.id, B: b.id });
  assert.deepEqual(room.recent?.history, end.history);
  assert.deepEqual([host.ready, a.ready, b.ready], [true, false, false]);
  assert.equal(snapshot(room, guest.id, 2, 9900).history.length, 0);
  assert.throws(
    () => applyCommand(room, host, { action: "start" }, 9900),
    /ready/,
  );
  assert.throws(
    () =>
      applyCommand(
        room,
        host,
        { action: "settings", rules: defaultRules },
        9900,
      ),
    /lobby/,
  );
  for (const p of [a, b])
    applyCommand(room, p, { action: "ready", value: true }, 9950);
  // Even if the caller has a different packet, the original misses win.
  applyCommand(room, host, { action: "start" }, 10000, packet, "review");
  assert.equal(room.deck.length, 2);
  assert.equal(s.match, "review");
  assert.equal(current(room).id, bonus.id);
  assert.equal(s.earned, false);
  assert.equal(s.target, "B");
  assert.equal(canAnswer(s, b, 10900), true);
  assert.equal(canAnswer(s, host, 10900), false);
  assert.throws(
    () => applyCommand(room, host, { action: "cancelReview" }, 10900),
    /waiting/,
  );
  applyCommand(room, b, { action: "submit", response: bonus.answer }, 11000);
  applyCommand(room, host, { action: "next" }, 11200);
  assert.equal(current(room).id, "three");
  applyCommand(room, a, { action: "buzz" }, 12100);
  applyCommand(room, a, { action: "submit", response: "0.25" }, 12200);
  assert.equal(snapshot(room, a.id, 3, 12300).upcoming, "finish");
  applyCommand(room, host, { action: "next" }, 12400);
  assert.deepEqual(scores(room), { A: 4, B: 10 });
  const final = snapshot(room, b.id, 4, 12500);
  assert.deepEqual(
    final.history.map((r) => r.question.id),
    ["two", "three"],
  );
  const [credited] = personalAttempts(
    final.match,
    "teams",
    final.history,
    b.id,
  );
  assert.equal(credited?.outcome, "correct");
  assert.ok(credited.question.bonus);
  assert.equal(credited.reading, "instant");
  assert.equal(credited.buzz, undefined);
  assert.throws(
    () => applyCommand(room, host, { action: "practiceTogether" }, 12550),
    /No unanswered/,
  );
  assert.throws(
    () => applyCommand(room, host, { action: "tieBreak" }, 12600, packet),
    /complete/,
  );
  applyCommand(room, host, { action: "lobby" }, 12700);
  assert.equal(s.reviewSet, undefined);
  assert.equal(s.phase, "lobby");
});

void test("a corrected bonus is excluded and a void cannot become a shared retry", () => {
  const { room, host, b } = match({ reading: "instant" }, packet.slice(0, 2));
  applyCommand(room, b, { action: "buzz" }, 2000);
  applyCommand(room, b, { action: "submit", response: tossup.answer }, 2100);
  applyCommand(room, host, { action: "next" }, 2200);
  applyCommand(
    room,
    b,
    { action: "submit", response: "spoken equivalent" },
    3100,
  );
  applyCommand(room, host, { action: "correct", ruling: 0 }, 3200);
  applyCommand(room, host, { action: "next" }, 3300);
  applyCommand(room, host, { action: "void" }, 4000);
  applyCommand(room, host, { action: "next" }, 4100);
  assert.equal(room.state.phase, "finished");
  assert.throws(
    () => applyCommand(room, host, { action: "practiceTogether" }, 4200),
    /No unanswered/,
  );
  assert.equal(room.history.length, 3);
  assert.deepEqual(scores(room), { A: 0, B: 14 });
});

void test("individual review retains the bonus earner, with a seated fallback after that player leaves", () => {
  for (const leave of [false, true]) {
    const { room, host, a, b, s } = match(
      { competition: "individual", reading: "instant" },
      packet.slice(0, 1),
    );
    applyCommand(room, b, { action: "buzz" }, 2000);
    applyCommand(room, b, { action: "submit", response: tossup.answer }, 2100);
    applyCommand(room, host, { action: "next" }, 2200);
    assert.equal(expire(room, 23000), true);
    applyCommand(room, host, { action: "next" }, 23100);
    applyCommand(room, host, { action: "practiceTogether" }, 23200);
    if (leave) applyCommand(room, b, { action: "leave" }, 23300);
    else applyCommand(room, b, { action: "ready", value: true }, 23300);
    applyCommand(room, a, { action: "ready", value: true }, 23400);
    applyCommand(room, host, { action: "start" }, 23500, [], "retry");
    assert.equal(s.phase, "answer");
    assert.equal(s.bonusPlayer, leave ? host.id : b.id);
    assert.equal(canAnswer(s, a, 24400), false);
    assert.equal(canAnswer(s, leave ? host : b, 24400), true);
    assert.ok(
      snapshot(room, host.id, 7, 24400).standings.every((p) => p.score === 0),
    );
  }
});

void test("only the host can cancel a queued review and a fresh match requires a new ready check", () => {
  const { room, host, a, b, s } = match(
    { reading: "instant" },
    packet.slice(0, 1),
  );
  assert.equal(expire(room, 7000), true);
  applyCommand(room, host, { action: "next" }, 7100);
  applyCommand(room, host, { action: "practiceTogether" }, 7200);
  for (const p of [a, b])
    applyCommand(room, p, { action: "ready", value: true }, 7350);
  assert.throws(
    () => applyCommand(room, b, { action: "cancelReview" }, 7400),
    /host/,
  );
  applyCommand(room, host, { action: "cancelReview" }, 7500);
  assert.equal(s.reviewSet, undefined);
  assert.equal(room.recent?.match, "first");
  assert.throws(
    () => applyCommand(room, host, { action: "start" }, 7600, packet),
    /ready/,
  );
  for (const p of [a, b])
    applyCommand(room, p, { action: "ready", value: true }, 7700);
  applyCommand(
    room,
    host,
    { action: "start" },
    7800,
    [{ first: card("fresh") }],
    "new",
  );
  assert.equal(current(room).id, "fresh");
});

void test("a successful challenge retracts rebound points and lets the correct captain answer", () => {
  const { room, host, a, b, guest, s } = match();
  applyCommand(room, host, { action: "buzz" }, 2000);
  applyCommand(
    room,
    host,
    { action: "submit", response: "equivalent wording" },
    2050,
  );
  applyCommand(room, b, { action: "buzz" }, 3000);
  applyCommand(room, b, { action: "submit", response: tossup.answer }, 3500);
  applyCommand(room, a, { action: "challenge" }, 3600);
  assert.throws(
    () => applyCommand(room, host, { action: "next" }, 3700),
    /challenge/,
  );
  assert.throws(
    () => applyCommand(room, a, { action: "correct", ruling: 0 }, 3800),
    /host/,
  );
  applyCommand(room, host, { action: "correct", ruling: 0 }, 3800);
  assert.equal(room.rulings.length, 1);
  assert.deepEqual(scores(room), { A: 4, B: 0 });
  applyCommand(room, host, { action: "next" }, 4000);
  assert.equal(current(room).bonus, true);
  assert.equal(s.target, "A");
  assert.equal(canAnswer(s, host), true);
  assert.equal(canAnswer(s, a), false);
  assert.equal(canBuzz(s, b), false);
  applyCommand(room, a, { action: "message", text: "My guess" }, 5000);
  assert.throws(() =>
    applyCommand(room, b, { action: "message", text: "Opposition" }, 5050),
  );
  for (const p of [host, a, b, guest]) {
    const view = snapshot(room, p.id, 4, 5100);
    assert.equal(view.messages.length, p.seat === "A" ? 1 : 0);
    assert.equal(view.solution, null);
  }
  applyCommand(room, host, { action: "submit", response: bonus.answer }, 5300);
  assert.deepEqual(scores(room), { A: 14, B: 0 });
  assert.equal(room.messages.length, 0);
  applyCommand(room, host, { action: "next" }, 5500);
  assert.equal(s.index, 1);
  const history = snapshot(room, host.id, 5, 5600).history;
  assert.deepEqual(
    history.map((h) => h.question.id),
    [tossup.id, bonus.id],
  );
  assert.deepEqual(
    history.map((h) => h.rulings.length),
    [1, 1],
  );
});

void test("pause and resume preserve the remaining clocks, including after interruptions", () => {
  const { room, host, b, s } = match({ halfMinutes: 8 });
  const before = s.halfEnd ?? 0;
  applyCommand(room, b, { action: "buzz" }, 2200);
  const deadline = s.deadline ?? 0;
  const prompt = snapshot(room, b.id, 2, 2200).prompt;
  applyCommand(room, host, { action: "pause" }, 2500);
  assert.throws(() =>
    applyCommand(room, b, { action: "submit", response: tossup.answer }, 2600),
  );
  assert.equal(expire(room, 40000), false);
  assert.equal(nextUpdate(room, 1, 40000), Infinity);
  applyCommand(room, host, { action: "resume" }, 42500);
  assert.equal(s.halfEnd, before + 40000);
  assert.equal(s.deadline, deadline + 40000);
  assert.deepEqual(snapshot(room, b.id, 3, 44000).prompt, prompt);
  assert.equal(expire(room, deadline + 39999), false);
  assert.equal(expire(room, deadline + 40000), true);
  assert.equal(s.target, "A");
  assert.equal(room.rulings[0]?.timeout, true);
  assert.equal(room.rulings[0].elapsed, 300);
  assert.equal(expire(room, s.deadline), true);
  assert.equal(s.phase, "review");
});

void test("a late wrong answer gives a fresh buzz window without rereading or a penalty", () => {
  const { room, host, b, s } = match({ speed: 0 });
  applyCommand(room, b, { action: "buzz" }, 2200);
  applyCommand(room, b, { action: "submit", response: "nothing" }, 3000);
  assert.equal(s.readEnd, 3000);
  assert.equal(s.deadline, 8000);
  assert.equal(s.target, "A");
  assert.equal(canBuzz(s, host), true);
  assert.deepEqual(scores(room), { A: 0, B: 0 });
  expire(room, 8000);
  applyCommand(
    room,
    host,
    { action: "adjust", team: "A", delta: -4, label: "Correction" },
    8100,
  );
  assert.equal(scores(room).A, -4);
  applyCommand(room, host, { action: "undoAdjustment" }, 8200);
  assert.equal(scores(room).A, 0);
  applyCommand(room, host, { action: "void" }, 8300);
  assert.equal(room.reason, "void");
  assert.equal(room.rulings.length, 0);
});

void test("moderator alone sees keys and controls recognition and judgment", () => {
  const { room, host, b, guest, s } = match({ moderated: true });
  assert.equal(host.seat, "watch");
  assert.equal(s.readEnd, null);
  assert.equal(
    snapshot(room, host.id, 1, 1200).solution?.answer,
    tossup.answer,
  );
  for (const user of [b, guest]) {
    const view = snapshot(room, user.id, 1, 5000);
    assert.equal(view.prompt?.prompt, "");
    assert.equal(view.solution, null);
  }
  assert.throws(() => applyCommand(room, b, { action: "read" }, 1800));
  applyCommand(room, host, { action: "read" }, 2000);
  assert.equal(s.deadline, 7000);
  applyCommand(room, b, { action: "buzz" }, 3000);
  assert.equal(s.deadline, null);
  assert.equal(canAnswer(s, b), false);
  assert.throws(() =>
    applyCommand(room, b, { action: "rule", verdict: "correct" }, 3500),
  );
  applyCommand(room, host, { action: "rule", verdict: "correct" }, 4000);
  applyCommand(room, host, { action: "next" }, 4500);
  applyCommand(room, host, { action: "read" }, 5000);
  assert.equal(s.deadline, 25000);
  assert.equal(expire(room, 25000), true);
  assert.equal(room.rulings[0]?.timeout, true);
  assert.deepEqual(scores(room), { A: 4, B: 0 });
});

void test("bonus drills alternate captains, with no buzz and no second bonus", () => {
  const { room, host, b, s } = match({ kind: "bonus", speed: 0 }, [
    { first: bonus },
    { first: card("new", { bonus: true }) },
  ]);
  assert.equal(s.target, "A");
  applyCommand(room, host, { action: "submit", response: bonus.answer }, 2000);
  applyCommand(room, host, { action: "next" }, 2100);
  assert.equal(s.target, "B");
  assert.equal(canAnswer(s, b), true);
  expire(room, 30000);
  applyCommand(room, host, { action: "next" }, 33000);
  const view = snapshot(room, host.id, 3, 33000);
  assert.equal(view.phase, "finished");
  assert.equal(view.history[1]?.question.id, "new");
  assert.deepEqual(view.scores, { A: 10, B: 0 });
});

void test("an earned bonus finishes before halftime and the clock restarts only with the host", () => {
  const { room, host, s } = match({ speed: 0, halfMinutes: 8 });
  applyCommand(room, host, { action: "buzz" }, 2000);
  applyCommand(room, host, { action: "submit", response: tossup.answer }, 2100);
  const half = s.halfEnd ?? 0;
  assert.equal(snapshot(room, host.id, 3, half).upcoming, "bonus");
  applyCommand(room, host, { action: "next" }, half);
  applyCommand(
    room,
    host,
    { action: "submit", response: bonus.answer },
    half + 900,
  );
  assert.equal(snapshot(room, host.id, 3, half + 900).upcoming, "halftime");
  applyCommand(room, host, { action: "next" }, half + 910);
  assert.equal(s.phase, "halftime");
  assert.equal(snapshot(room, host.id, 3, half + 1200).prompt, null);
  applyCommand(room, host, { action: "next" }, half + 120000);
  assert.equal(s.half, 2);
  assert.equal(s.halfEnd, half + 120000 + 480000);
  expire(room, half + 140000);
  applyCommand(room, host, { action: "next" }, half + 600000);
  assert.equal(s.phase, "finished");
});

void test("ties retain points and history, rematches retain the roster and reset gameplay", () => {
  const { room, host, a, s } = match({ speed: 0 }, [
    packet[0] ?? { first: tossup },
  ]);
  expire(room, 10000);
  applyCommand(room, host, { action: "next" }, 10001);
  assert.equal(s.phase, "finished");
  applyCommand(room, host, { action: "tieBreak" }, 10002, [
    { first: card("tie") },
  ]);
  assert.equal(s.tieBreak, true);
  assert.equal(current(room).id, "tie");
  assert.equal(room.history.length, 1);
  applyCommand(room, host, { action: "finish" }, 11000);
  applyCommand(room, host, { action: "lobby" }, 12000);
  assert.equal(s.phase, "lobby");
  assert.equal(s.match, "");
  assert.equal(a.ready, false);
  assert.deepEqual(scores(room), { A: 0, B: 0 });
  assert.equal(room.deck.length, 0);
  assert.equal(room.history.length, 0);
});

void test("players can recover an offline host, while a spectator cannot displace a player", () => {
  const { room, host, a, guest, s } = match();
  const now = 1100 + OFFLINE_MS;
  a.lastSeen = now;
  assert.throws(() => applyCommand(room, a, { action: "claim" }, 1200));
  assert.throws(() => applyCommand(room, guest, { action: "claim" }, now));
  applyCommand(room, a, { action: "claim" }, now);
  assert.equal(s.host, a.id);
  assert.throws(() => applyCommand(room, host, { action: "finish" }, now + 1));
  applyCommand(room, a, { action: "leave" }, now + 2);
  assert.ok(room.members.every((p) => p.id !== a.id));
  assert.ok(room.members.some((p) => p.id === s.host));
});

void test("an offline moderator can be replaced by a spectator or by switching to automatic play", () => {
  const t = OFFLINE_MS + 1200;
  const oral = match({ moderated: true });
  oral.guest.lastSeen = oral.b.lastSeen = t;
  assert.throws(() => applyCommand(oral.room, oral.b, { action: "claim" }, t));
  applyCommand(oral.room, oral.guest, { action: "claim" }, t);
  assert.equal(oral.s.rules.moderated, true);
  assert.equal(snapshot(oral.room, oral.host.id, 2, t).solution, null);
  assert.equal(
    snapshot(oral.room, oral.guest.id, 2, t).solution?.id,
    tossup.id,
  );

  const automatic = match({ moderated: true });
  automatic.b.lastSeen = t;
  applyCommand(automatic.room, automatic.b, { action: "claim" }, t);
  assert.equal(automatic.s.rules.moderated, false);
  assert.equal(automatic.b.seat, "A");
  assert.ok(automatic.s.deadline && automatic.s.deadline > t);
  assert.equal(snapshot(automatic.room, automatic.b.id, 2, t).solution, null);
});

void test("a spoken buzz survives a moderator leaving with no spectator", () => {
  const { room, host, b, guest, s } = match({ moderated: true });
  applyCommand(room, guest, { action: "leave" }, 1300);
  applyCommand(room, b, { action: "buzz" }, 1500);
  applyCommand(room, host, { action: "leave" }, 2000);
  assert.equal(s.host, b.id);
  assert.equal(s.deadline, 12000);
  assert.equal(canAnswer(s, b), true);
  applyCommand(room, b, { action: "submit", response: tossup.answer }, 2500);
  assert.equal(scores(room).A, 4);
  applyCommand(room, b, { action: "finish" }, 2600);
  const { history } = snapshot(room, b.id, 3, 2700);
  assert.equal(
    personalAttempts(s.match, "teams", history, b.id)[0]?.reading,
    undefined,
  );
});

void test("a moderator handing off after a ruling cannot turn manual attempts into audio scores", () => {
  const { room, host, b, guest, s } = match({
    moderated: true,
    reading: "audio",
  });
  applyCommand(room, guest, { action: "leave" }, 1300);
  applyCommand(room, b, { action: "buzz" }, 1500);
  applyCommand(room, host, { action: "rule", verdict: "correct" }, 1900);
  applyCommand(room, host, { action: "leave" }, 2100);
  assert.equal(s.rules.moderated, false);
  applyCommand(room, b, { action: "finish" }, 2200);
  const { history } = snapshot(room, b.id, 3, 2300);
  const [attempt] = personalAttempts(s.match, "teams", history, b.id);
  assert.ok(attempt);
  assert.equal(attempt.reading, undefined);
  assert.deepEqual(attempt.buzz, { ms: 400 });
});

void test("mixed manual and automatic rebounds remember the reading each player heard", () => {
  const { room, host, a, b, guest, s } = match({
    moderated: true,
    reading: "words",
  });
  applyCommand(room, guest, { action: "leave" }, 1300);
  applyCommand(room, b, { action: "buzz" }, 1400);
  applyCommand(room, host, { action: "rule", verdict: "incorrect" }, 1500);
  applyCommand(room, host, { action: "leave" }, 1600);
  applyCommand(room, a, { action: "buzz" }, 2800);
  applyCommand(room, a, { action: "submit", response: tossup.answer }, 2900);
  applyCommand(room, b, { action: "finish" }, 3100);
  const { history } = snapshot(room, b.id, 3, 3200);
  const [manual] = personalAttempts(s.match, "teams", history, b.id);
  const [automatic] = personalAttempts(s.match, "teams", history, a.id);
  assert.ok(manual && automatic);
  assert.equal(manual.reading, undefined);
  assert.equal(automatic.reading, "words");
  assert.deepEqual(automatic.buzz, { ms: 400, word: 2 });
});

void test("private sound alerts cannot score, reveal audio, trigger for spectators or impersonate players", () => {
  const { room, s, host, a, b, guest } = match({
    moderated: true,
    blurtChecks: true,
  });
  const alert = { action: "activity" } as const;
  assert.throws(() => applyCommand(room, guest, alert, 1200));
  applyCommand(room, a, alert, 1250);
  applyCommand(room, a, alert, 1275);
  assert.equal(s.phase, "open");
  assert.deepEqual(scores(room), { A: 0, B: 0 });
  assert.deepEqual(snapshot(room, host.id, 1, 1300).alerts, [
    {
      id: a.id,
      name: a.name,
      team: a.seat,
      at: 1250,
      early: true,
      stage: "beforeBuzz",
    },
  ]);
  for (const player of [guest, a, b])
    assert.deepEqual(snapshot(room, player.id, 1, 1300).alerts, []);
  assert.throws(() =>
    applyCommand(room, a, { action: "callBlurt", id: a.id }, 1350),
  );
  applyCommand(room, host, { action: "dismissAlert", id: a.id }, 1350);
  assert.deepEqual(snapshot(room, host.id, 1, 1360).alerts, []);
  assert.throws(() =>
    applyCommand(room, host, { action: "callBlurt", id: a.id }, 1400),
  );
  applyCommand(room, a, { action: "buzz" }, 1450);
  applyCommand(room, a, alert, 1500);
  assert.equal(
    snapshot(room, host.id, 1, 1550).alerts[0]?.stage,
    "beforeRecognition",
  );
  assert.throws(() => applyCommand(room, b, alert, 1550));
  assert.throws(
    () =>
      applyCommand(room, host, { action: "rule", verdict: "correct" }, 1600),
    /Recognize/,
  );
  applyCommand(room, host, { action: "recognize" }, 1650);
  assert.throws(() => applyCommand(room, a, alert, 1700));
  applyCommand(room, host, { action: "rule", verdict: "correct" }, 1800);
  assert.deepEqual(room.alerts, []);
  applyCommand(room, host, { action: "next" }, 1900);
  assert.throws(() => applyCommand(room, a, alert, 2100));
  applyCommand(room, host, { action: "read" }, 3000);
  applyCommand(room, host, { action: "bonusBegan" }, 22995);
  assert.equal(expire(room, 24000), false);
  applyCommand(room, host, { action: "rule", verdict: "correct" }, 24500);
  assert.equal(room.rulings[0]?.elapsed, 22995 - 1900);
});

void test("only a confirmed interruption awards points for a blurt, with a rebound either way", () => {
  for (const early of [false, true]) {
    const { room, b, host, s } = match({ moderated: true, blurtChecks: true });
    if (!early) applyCommand(room, host, { action: "read" }, 1600);
    applyCommand(room, b, { action: "activity" }, 1700);
    applyCommand(room, host, { action: "callBlurt", id: b.id }, 1800);
    assert.equal(s.phase, "open");
    assert.equal(s.target, "B");
    assert.deepEqual(scores(room), { A: 0, B: early ? 4 : 0 });
    assert.equal(room.rulings[0]?.blurt, true);
    assert.equal(room.alerts.length, 0);
  }
});

void test("challenges hold the clock, permit the challenger to explain and cap rejected challenges", () => {
  const { room, b, host, s } = match({ halfMinutes: 8, speed: 0 });
  const half = s.halfEnd ?? 0;
  expire(room, 9000);
  applyCommand(room, b, { action: "challenge" }, 9500);
  assert.throws(() =>
    applyCommand(room, host, { action: "explain", note: "no" }, 9600),
  );
  applyCommand(
    room,
    b,
    { action: "explain", note: "Please check the last choice." },
    9600,
  );
  assert.equal(s.challenge?.note, "Please check the last choice.");
  assert.equal(snapshot(room, host.id, 2, half + 3000).upcoming, "question");
  applyCommand(room, host, { action: "dismiss" }, 10500);
  assert.equal(s.halfEnd, half + 1000);
  assert.equal(s.denied.B, 1);
  applyCommand(room, host, { action: "next" }, 11000);
  expire(room, 19000);
  applyCommand(room, b, { action: "challenge" }, 21000);
  applyCommand(room, host, { action: "dismiss" }, 22000);
  assert.equal(s.denied.B, 2);
  assert.throws(
    () => applyCommand(room, b, { action: "challenge" }, 23000),
    /No challenges left/,
  );
});

void test("overturning an accepted first answer gives the opponent the next unexposed toss-up", () => {
  const { room, b, host, s } = match({ speed: 0 });
  applyCommand(room, host, { action: "buzz" }, 2100);
  applyCommand(room, host, { action: "submit", response: tossup.answer }, 2250);
  applyCommand(room, b, { action: "challenge" }, 2400);
  applyCommand(room, host, { action: "correct", ruling: 0 }, 2600);
  assert.equal(s.denied.B, 0);
  applyCommand(room, host, { action: "next" }, 2800);
  assert.equal(s.target, "B");
  assert.equal(canBuzz(s, host), false);
  applyCommand(room, b, { action: "buzz" }, 4100);
  applyCommand(room, b, { action: "submit", response: "wrong" }, 4300);
  assert.equal(s.phase, "review");
});

const freeForAll = {
  competition: "individual",
  speed: 0,
  interrupts: false,
} as const;

void test("free-for-all keeps each player on an independent score with exactly one buzz per toss-up", () => {
  const { room, host, a, b, guest, s } = match(freeForAll);
  assert.ok([host, a, b].every((p) => p.seat === "play"));
  assert.equal(guest.seat, "watch");
  assert.deepEqual(s.captains, { A: null, B: null });
  const view = () => snapshot(room, guest.id, 2, 5000);
  const score = (id: string) =>
    view().standings.find((p) => p.id === id)?.score;
  for (const [i, player] of [host, b].entries()) {
    applyCommand(room, player, { action: "buzz" }, 2000 + i * 200);
    assert.ok(canAnswer(s, player));
    applyCommand(
      room,
      player,
      { action: "submit", response: "another guess" },
      2100 + i * 200,
    );
    assert.equal(canBuzz(s, player), false);
    assert.equal(canBuzz(s, a), true);
    assert.equal(canBuzz(s, guest), false);
    assert.equal(score(player.id), 0);
    assert.equal(view().solution, null);
    assert.equal(view().rulings[i]?.response, "");
    assert.throws(
      () => applyCommand(room, player, { action: "buzz" }, 2150 + i * 200),
      /locked/,
    );
  }
  assert.deepEqual(s.lockedOut, [host.id, b.id]);
  applyCommand(room, a, { action: "buzz" }, 2500);
  applyCommand(room, a, { action: "submit", response: tossup.answer }, 2600);
  assert.equal(view().upcoming, "bonus");
  assert.equal(score(a.id), 4);
  assert.equal(view().rulings.length, 3);
  applyCommand(room, host, { action: "next" }, 2700);
  assert.equal(s.bonusPlayer, a.id);
  assert.ok(canAnswer(s, a));
  assert.equal(canAnswer(s, b), false);
  assert.throws(() =>
    applyCommand(room, host, { action: "message", text: "hi" }, 3600),
  );
  assert.throws(() =>
    applyCommand(room, host, { action: "submit", response: "guess" }, 3600),
  );
  applyCommand(room, a, { action: "submit", response: bonus.answer }, 3700);
  assert.equal(score(a.id), 14);
  applyCommand(
    room,
    host,
    { action: "adjustPlayer", id: b.id, delta: 2, label: "Correction" },
    3800,
  );
  assert.equal(score(b.id), 2);
  assert.throws(() =>
    applyCommand(
      room,
      host,
      { action: "adjust", team: "A", delta: 3, label: "extra" },
      3900,
    ),
  );
  applyCommand(room, host, { action: "undoAdjustment" }, 3900);
  applyCommand(room, host, { action: "next" }, 4000);
  assert.ok([a, b, host].every((p) => canBuzz(s, p)));
  applyCommand(room, a, { action: "leave" }, 4100);
  assert.deepEqual(
    view().standings.map((p) => p.score),
    [14, 0, 0],
  );
  assert.equal(view().standings[0]?.name, a.name);
});

void test("individual penalties and corrections apply only to the person answering", () => {
  const { room, host, b, a, s } = match({
    ...freeForAll,
    speed: 180,
    interrupts: true,
  });
  applyCommand(room, host, { action: "buzz" }, 2000);
  applyCommand(room, host, { action: "submit", response: "miss" }, 2100);
  assert.deepEqual(
    snapshot(room, a.id, 1, 2200).standings.map((p) => p.score),
    [0, 0, -4],
  );
  applyCommand(room, b, { action: "buzz" }, 3000);
  applyCommand(room, b, { action: "submit", response: tossup.answer }, 3100);
  applyCommand(room, host, { action: "challenge" }, 3300);
  applyCommand(room, host, { action: "correct", ruling: 0 }, 3400);
  const view = snapshot(room, a.id, 1, 3500);
  assert.deepEqual(
    view.standings.map((p) => p.score),
    [4, 0, 0],
  );
  assert.deepEqual(view.standings[0], {
    id: host.id,
    name: host.name,
    score: 4,
  });
  assert.equal(view.rulings.length, 1);
  applyCommand(room, host, { action: "next" }, 3600);
  assert.equal(s.bonusPlayer, host.id);
});

void test("sudden death includes only the tied leaders and ends on the first correct toss-up", () => {
  const { room, host, b, a, s } = match(freeForAll, [{ first: tossup }]);
  expire(room, 7200);
  applyCommand(
    room,
    host,
    { action: "adjustPlayer", id: host.id, delta: -2, label: "Correction" },
    7300,
  );
  applyCommand(room, host, { action: "next" }, 7400);
  applyCommand(room, host, { action: "tieBreak" }, 7500, [
    { first: card("extra") },
    { first: card("extra2") },
  ]);
  assert.equal(s.tieBreak, true);
  assert.equal(canBuzz(s, host), false);
  assert.ok(canBuzz(s, a) && canBuzz(s, b));
  assert.throws(
    () => applyCommand(room, host, { action: "buzz" }, 8500),
    /locked/,
  );
  applyCommand(room, a, { action: "buzz" }, 8600);
  applyCommand(room, a, { action: "submit", response: "?" }, 8700);
  applyCommand(room, b, { action: "buzz" }, 8800);
  applyCommand(
    room,
    b,
    { action: "submit", response: current(room).answer },
    8900,
  );
  assert.equal(snapshot(room, b.id, 2, 9000).upcoming, "finish");
  applyCommand(room, host, { action: "next" }, 9100);
  const view = snapshot(room, b.id, 3, 9200);
  assert.equal(view.phase, "finished");
  assert.deepEqual(
    view.standings.map((p) => p.score),
    [4, 0, -2],
  );
  assert.equal(view.history.length, 2);
  assert.throws(() =>
    applyCommand(room, host, { action: "tieBreak" }, 9300, [
      { first: card("extra3") },
    ]),
  );
});

void test("individual bonus drills rotate players and skip spectators", () => {
  const { room, host, b, a, s } = match(
    { ...freeForAll, kind: "bonus" },
    [1, 2, 3, 4].map((i) => ({ first: card("q" + i, { bonus: true }) })),
  );
  for (const [i, p] of [host, b, a, host].entries()) {
    const now = 2200 + i * 1200;
    assert.equal(s.bonusPlayer, p.id);
    assert.ok(canAnswer(s, p));
    applyCommand(
      room,
      p,
      { action: "submit", response: current(room).answer },
      now,
    );
    applyCommand(room, host, { action: "next" }, now + 50);
  }
  assert.equal(s.phase, "finished");
  assert.deepEqual(
    snapshot(room, b.id, 3, 6000).standings.map((p) => p.score),
    [20, 10, 10],
  );
});

void test("a confirmed blurt only locks out that player in a moderated free-for-all", () => {
  const { room, host, b, a, s } = match({
    ...freeForAll,
    moderated: true,
    blurtChecks: true,
  });
  applyCommand(room, b, { action: "activity" }, 1300);
  assert.equal(snapshot(room, host.id, 3, 1400).alerts[0]?.team, null);
  applyCommand(room, host, { action: "callBlurt", id: b.id }, 1500);
  assert.ok(canBuzz(s, a));
  assert.equal(canBuzz(s, b), false);
  applyCommand(room, a, { action: "buzz" }, 1700);
  applyCommand(room, host, { action: "recognize" }, 1750);
  applyCommand(room, host, { action: "rule", verdict: "correct" }, 1800);
  assert.equal(snapshot(room, a.id, 5, 1850).standings[0]?.score, 4);
  applyCommand(room, host, { action: "next" }, 1900);
  assert.equal(s.bonusPlayer, a.id);
});

void test("changing competitions resets readiness and seats without moving spectators onto the field", () => {
  const { room, host, b, a, guest, s } = lobby();
  b.ready = a.ready = true;
  applyCommand(
    room,
    host,
    { action: "settings", rules: { ...defaultRules, ...freeForAll } },
    1400,
  );
  assert.deepEqual(
    [host.seat, b.seat, a.seat, guest.seat],
    ["play", "play", "play", "watch"],
  );
  assert.equal(a.ready, false);
  assert.throws(() => applyCommand(room, host, { action: "balance" }, 1500));
  assert.throws(() =>
    applyCommand(room, b, { action: "seat", id: b.id, seat: "A" }, 1600),
  );
  applyCommand(room, host, { action: "settings", rules: defaultRules }, 1700);
  assert.deepEqual(
    [host.seat, b.seat, a.seat, guest.seat],
    ["A", "B", "A", "watch"],
  );
  assert.equal(s.captains.B, b.id);
});

void test("team results remember the contest even after an opponent leaves", () => {
  const { room, host, b, s } = match({ speed: 0 });
  applyCommand(room, host, { action: "buzz" }, 2000);
  applyCommand(room, host, { action: "submit", response: tossup.answer }, 2250);
  applyCommand(room, host, { action: "finish" }, 2600);
  applyCommand(room, b, { action: "leave" }, 2800);
  assert.equal(s.twoTeams, true);
  assert.equal(snapshot(room, host.id, 7, 3000).count, 1);
  assert.equal(scores(room).A, 4);
  applyCommand(room, host, { action: "lobby" }, 3100);
  assert.equal(s.twoTeams, false);
});

void test("a moderator who has seen an answer cannot take the floor when passing the role", () => {
  const { room, host, guest } = match({ moderated: true });
  applyCommand(room, host, { action: "host", id: guest.id }, 1400);
  applyCommand(room, guest, { action: "pause" }, 1600);
  assert.throws(
    () =>
      applyCommand(
        room,
        guest,
        { action: "seat", id: host.id, seat: "B" },
        1700,
      ),
    /next question/,
  );
  applyCommand(room, guest, { action: "resume" }, 1850);
  applyCommand(room, guest, { action: "void" }, 1900);
  applyCommand(room, guest, { action: "seat", id: host.id, seat: "B" }, 2000);
  applyCommand(room, guest, { action: "next" }, 2100);
  assert.ok(canBuzz(room.state, host));
});

void test("a moderator can call an audible blurt from an eligible player without mic checks", () => {
  const { room, s, b, a, host, guest } = match({ moderated: true });
  const call = { action: "manualBlurt", id: b.id } as const;
  assert.throws(() => applyCommand(room, a, call, 1300), /host/);
  assert.throws(
    () => applyCommand(room, host, { ...call, id: guest.id }, 1300),
    /eligible/,
  );
  applyCommand(room, host, call, 1400);
  assert.deepEqual(scores(room), { A: 0, B: 4 });
  assert.equal(room.rulings[0]?.blurt, true);
  assert.equal(s.target, "B");
  assert.throws(() => applyCommand(room, host, call, 1500), /eligible/);
  applyCommand(room, host, { action: "read" }, 1700);
  applyCommand(room, host, { ...call, id: a.id }, 1800);
  assert.equal(s.phase, "review");
  assert.deepEqual(scores(room), { A: 0, B: 4 });
});

void test("a confirmed sound before a buzz uses the time of the interruption", () => {
  const { room, b, host } = match({ moderated: true, blurtChecks: true });
  applyCommand(room, b, { action: "activity" }, 1300);
  applyCommand(room, host, { action: "read" }, 1500);
  applyCommand(room, b, { action: "buzz" }, 1800);
  applyCommand(room, host, { action: "callBlurt", id: b.id }, 2000);
  assert.equal(room.rulings[0]?.elapsed, 200);
  assert.deepEqual(scores(room), { A: 0, B: 4 });
});

void test("explicit instant mode has no interrupt window even with a stored reading speed", () => {
  const { room, host, s } = match({ reading: "instant", speed: 240 });
  assert.equal(s.readEnd, s.started);
  assert.equal(
    snapshot(room, host.id, 1, s.started).prompt?.prompt,
    tossup.prompt,
  );
  applyCommand(room, host, { action: "buzz" }, s.started);
  assert.equal(s.buzz?.early, false);
});

void test("automatic voice keeps all written content hidden and stops for an interruption", () => {
  const { room, host, b, s } = match({ reading: "audio" });
  assert.equal(canBuzz(s, host), false);
  scheduleRecording(room, 1600, 9000);
  assert.equal(s.readEnd, 11900);
  assert.equal(nextUpdate(room, 0, 3000), 16900);
  assert.throws(
    () => applyCommand(room, host, { action: "buzz" }, 2800),
    /start/,
  );
  assert.throws(
    () => applyCommand(room, host, { action: "repeat" }, 3400),
    /bonus/,
  );
  applyCommand(room, host, { action: "buzz" }, 5000);
  const early = snapshot(room, b.id, 2, 5100);
  assert.equal(early.buzz?.early, true);
  assert.equal(early.prompt?.prompt, "");
  assert.equal(early.solution, null);
  applyCommand(room, host, { action: "submit", response: "wrong" }, 5500);
  assert.equal(s.target, "B");
  assert.equal(s.readEnd, null);
  assert.equal(s.deadline, null);
  scheduleRecording(room, 6000, 9000);
  assert.equal(snapshot(room, b.id, 3, 17000).prompt?.prompt, "");
  applyCommand(room, b, { action: "buzz" }, 17000);
  assert.equal(s.buzz?.early, false);
  assert.equal(snapshot(room, b.id, 4, 17100).prompt?.prompt, "");
  applyCommand(room, b, { action: "submit", response: tossup.answer }, 17500);
  assert.equal(
    snapshot(room, host.id, 5, 17501).solution?.prompt,
    tossup.prompt,
  );
  assert.equal(s.phase, "review");
});

void test("a late miss in audio mode opens a fresh buzz window without restarting the voice", () => {
  const { room, host, b, s } = match({ reading: "audio" });
  scheduleRecording(room, 1200, 10000);
  applyCommand(room, host, { action: "buzz" }, 13000);
  applyCommand(room, host, { action: "submit", response: "guess" }, 13900);
  assert.equal(s.readEnd, s.started);
  assert.equal(s.deadline, 18900);
  assert.equal(canBuzz(s, b), true);
  assert.equal(snapshot(room, b.id, 10, 14000).prompt?.prompt, "");
});

void test("only the captain can replay a complete bonus, with the same time, discussion and score", () => {
  const { room, host, a, b, guest, s } = match({ reading: "audio" });
  scheduleRecording(room, 1200, 2000);
  applyCommand(room, host, { action: "buzz" }, 5100);
  applyCommand(room, host, { action: "submit", response: tossup.answer }, 5300);
  applyCommand(room, host, { action: "next" }, 5500);
  assert.equal(s.earned, true);
  assert.equal(canAnswer(s, host, 6000), false);
  scheduleRecording(room, 5700, 8000);
  assert.throws(
    () =>
      applyCommand(
        room,
        host,
        { action: "submit", response: bonus.answer },
        13000,
      ),
    /answer/,
  );
  assert.equal(canRepeat(s, host, 14999), false);
  assert.equal(canRepeat(s, host, 15000), true);
  assert.equal(canRepeat(s, host, 35000), false);
  applyCommand(room, a, { action: "message", text: "team note" }, 15500);
  for (const p of [a, b, guest])
    assert.throws(
      () => applyCommand(room, p, { action: "repeat" }, 16000),
      /bonus/,
    );
  const originalTurn = s.recordingTurn;
  assert.ok(originalTurn);
  applyCommand(room, host, { action: "repeat" }, 19000);
  assert.equal(s.recordingTurn, originalTurn);
  assert.notEqual(s.turn, originalTurn);
  assert.equal(s.repeat?.remaining, 16000);
  assert.equal(canRepeat(s, host, 20000), false);
  assert.equal(snapshot(room, a.id, 7, 20000).messages[0]?.text, "team note");
  assert.deepEqual(snapshot(room, b.id, 7, 20000).messages, []);
  assert.equal(s.readEnd, 28300);
  assert.equal(s.deadline, 44300);
  assert.equal(canAnswer(s, host, 28299), false);
  applyCommand(room, host, { action: "pause" }, 25000);
  applyCommand(room, host, { action: "resume" }, 27000);
  assert.equal(s.deadline, 46300);
  assert.equal(s.recordingTurn, originalTurn);
  assert.equal(canRepeat(s, host, 30299), false);
  applyCommand(room, host, { action: "repeat" }, 31300);
  assert.equal(s.deadline, 55600);
  assert.equal(s.readEnd, 40600);
  applyCommand(room, host, { action: "submit", response: bonus.answer }, 41600);
  assert.deepEqual(scores(room), { A: 14, B: 0 });
  assert.equal(room.rulings[0]?.elapsed, 14000);
  assert.equal(s.repeat, undefined);
});

void test("free-for-all bonus-only players rotate and only the current player can repeat", () => {
  const { room, host, a, b, s } = match(
    { reading: "audio", kind: "bonus", competition: "individual" },
    [{ first: bonus }, { first: { ...bonus, id: "next" } }],
  );
  assert.equal(s.bonusPlayer, host.id);
  scheduleRecording(room, 1200, 5000);
  for (const p of [a, b]) assert.equal(canRepeat(s, p, 8000), false);
  applyCommand(room, host, { action: "repeat" }, 8000);
  assert.equal(expire(room, 33799), false);
  assert.equal(expire(room, 33800), true);
  assert.equal(s.phase, "review");
  assert.equal(room.rulings[0]?.timeout, true);
  applyCommand(room, host, { action: "next" }, 34500);
  assert.equal(s.bonusPlayer, b.id);
  assert.equal(s.repeat, undefined);
});

void test("a moderator's full reread resumes the remaining bonus clock only when finished", () => {
  const { room, host, b, s } = match({ kind: "bonus", moderated: true }, [
    { first: bonus },
  ]);
  applyCommand(room, host, { action: "read" }, 4000);
  assert.throws(
    () => applyCommand(room, b, { action: "repeat" }, 5000),
    /bonus/,
  );
  applyCommand(room, host, { action: "repeat" }, 8500);
  assert.equal(s.readEnd, null);
  assert.equal(s.deadline, null);
  assert.equal(expire(room, 30000), false);
  applyCommand(room, host, { action: "read" }, 32000);
  assert.equal(s.deadline, 47500);
  applyCommand(room, host, { action: "bonusBegan" }, 37000);
  assert.throws(
    () => applyCommand(room, host, { action: "repeat" }, 38000),
    /bonus/,
  );
});
