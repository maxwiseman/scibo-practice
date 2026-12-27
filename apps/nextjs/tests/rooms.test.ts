import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";

import type { Command, Packet } from "../src/lib/room/protocol";
import type { Round } from "../src/lib/room/types";
import { packet } from "../src/lib/room/protocol";
import { defaultRules, ROOM_SIZE } from "../src/lib/room/types";
import {
  clockSample,
  decodeUpdate,
  encodeUpdate,
  estimateClock,
} from "../src/lib/room/updates";
import { draw, handlePacket, roomAudio } from "../src/server/room/service";
import { RoomError } from "../src/server/room/state";
import { localStore } from "../src/server/room/store";
import { waitingPlayers } from "../src/server/room/watch";
import { card } from "./fixtures";

async function setup(
  deck: Round[] = [
    { first: card("first"), bonus: card("second", { bonus: true }) },
  ],
) {
  const db = await localStore("file::memory:");
  async function send(input: Packet) {
    const result = await handlePacket(
      db,
      packet.parse(input),
      new AbortController().signal,
      () => Promise.resolve(deck),
    );
    assert.ok(result && "view" in result);
    return result;
  }
  async function enter(input: Extract<Packet, { type: "create" | "join" }>) {
    const result = await send(input);
    assert.ok(result.token);
    return { id: result.view.me, token: result.token, code: result.view.code };
  }
  const rules = { ...defaultRules, moderated: true };
  const host = await enter({ type: "create", rules, name: "Host" });
  const code = host.code;
  const join = (name: string, watch = false) =>
    enter({ type: "join", name, code, watch });
  const act = (
    player: typeof host,
    turn: number,
    command: Command,
    requestId = randomUUID(),
  ) =>
    send({ type: "act", token: player.token, code, turn, requestId, command });
  const read = (player: typeof host) =>
    send({ type: "sync", code, token: player.token, since: -1, shown: 0 });
  return { db, host, code, join, act, read };
}

void test("eight simultaneous joins and buzzes admit exactly one winner with a recoverable seat", async () => {
  const { db, host, code, join, act, read } = await setup();
  const players = await Promise.all(
    Array.from({ length: 8 }, (_, i) => join("Player " + i)),
  );
  await Promise.all(
    players.map((p) => act(p, 0, { action: "ready", value: true })),
  );
  const { view } = await act(host, 0, { action: "start" });
  assert.equal(view.members.length, 9);
  assert.equal(view.solution?.answer, "0.25");
  const watch = await join("Spectator", true);
  await assert.rejects(act(watch, view.turn, { action: "buzz" }), /locked/);
  const buzzes = await Promise.allSettled(
    players.map((p) => act(p, view.turn, { action: "buzz" })),
  );
  const winners = buzzes.filter((r) => r.status === "fulfilled");
  assert.equal(winners.length, 1);
  for (const result of buzzes) {
    if (result.status === "rejected")
      assert.ok(
        result.reason instanceof RoomError && result.reason.status === 409,
      );
  }
  const current = (await read(host)).view;
  assert.ok(current.buzz);
  const winner = players.find((p) => p.id === current.buzz?.id);
  assert.ok(winner);
  const fresh = (await read(winner)).view;
  assert.deepEqual(fresh.buzz, current.buzz);
  assert.equal(fresh.solution, null);
  const publicView = JSON.stringify((await read(watch)).view);
  for (const secret of [
    "0.25",
    "private",
    "keys",
    "deck",
    "requests",
    ...players.map((p) => p.token),
  ]) {
    assert.ok(!publicView.includes(secret));
  }
  await assert.rejects(
    act(winner, current.turn, { action: "rule", verdict: "correct" }),
    /host/,
  );
  const requestId = randomUUID();
  const command = { action: "rule", verdict: "correct" } as const;
  const { view: scored } = await act(host, current.turn, command, requestId);
  const { view: retry } = await act(host, current.turn, command, requestId);
  assert.equal(retry.turn, scored.turn);
  assert.equal(retry.version, scored.version);
  assert.ok(current.buzz.team);
  assert.equal(retry.scores[current.buzz.team], 4);
  assert.equal(retry.upcoming, "bonus");
  await assert.rejects(act(host, current.turn, { action: "next" }), /moved on/);
  const stored = await db.get(code);
  assert.ok(stored);
  assert.equal(await db.get(code, stored.version), null);
  assert.equal(await db.write(stored.room, stored.version - 1), false);
  assert.equal(await db.write(stored.room, 0), false);
  assert.equal(JSON.stringify(stored).includes(winner.token), false);
});

void test("long polls wake on a room update and removed seats lose access immediately", async () => {
  const { db, host, code, join, act, read } = await setup();
  const player = await join("Guest");
  const before = (await read(player)).view;
  const sync = {
    type: "sync",
    code,
    token: player.token,
    since: before.version,
    shown: 0,
  } as const;
  const ctl = new AbortController();
  const waiting = handlePacket(db, sync, ctl.signal);
  await act(host, before.turn, { action: "lock", value: true });
  const changed = await waiting;
  assert.ok(changed && "view" in changed && changed.view.locked);
  ctl.abort();
  assert.equal(await handlePacket(db, sync, ctl.signal), null);
  await assert.rejects(read({ ...player, token: randomUUID() }), /seat/);
  await act(host, before.turn, { action: "remove", id: player.id });
  await assert.rejects(read(player), /seat/);
  const left = await handlePacket(
    db,
    {
      type: "act",
      code,
      token: host.token,
      requestId: randomUUID(),
      turn: before.turn,
      command: { action: "leave" },
    },
    new AbortController().signal,
  );
  assert.deepEqual(left, { left: true });
  assert.equal(await db.get(code), null);
});

void test("expired server clocks preempt late buzzes even when every browser was offline", async () => {
  const { db, host, code, join, act, read } = await setup();
  const player = await join("Player");
  await act(player, 0, { action: "ready", value: true });
  const { view } = await act(host, 0, { action: "start" });
  const row = await db.get(code);
  assert.ok(row);
  row.room.state.deadline = Date.now() - 1;
  assert.equal(await db.write(row.room, row.version), true);
  await assert.rejects(act(player, view.turn, { action: "buzz" }), /moved on/);
  const expired = (await read(player)).view;
  assert.equal(expired.phase, "review");
  assert.equal(expired.reason, "time");
  assert.equal(expired.buzz, null);
});

void test("rejects invalid room parameters before storage", () => {
  const create = { type: "create", name: "Player", rules: defaultRules };
  for (const override of [
    { count: 0 },
    { speed: -1 },
    { reading: "spoilers" },
    { topics: [] },
    { answerSeconds: 1000 },
    { names: { A: "Mars", B: "mars" } },
  ]) {
    assert.equal(
      packet.safeParse({ ...create, rules: { ...defaultRules, ...override } })
        .success,
      false,
    );
  }
  assert.equal(packet.safeParse({ ...create, name: "   " }).success, false);
  assert.equal(
    packet.safeParse({ type: "join", code: "Z", name: "Guest", watch: true })
      .success,
    false,
  );
});

void test("small reading updates and score deltas reconstruct the exact same client state as a rejoin", async () => {
  const { host, code, act, join, read } = await setup();
  const p = await join("Student");
  await act(p, 0, { action: "ready", value: true });
  const { view } = await act(host, 0, { action: "start" });
  await act(host, view.turn, { action: "void" });
  const review = (await read(p)).view;
  const sync = {
    type: "sync",
    code,
    token: p.token,
    since: review.version,
    shown: 0,
    known: { match: review.match, count: 0 },
  } as const;
  const update = (await read(p)).view;
  const tick = encodeUpdate(sync, { view: update });
  assert.ok(tick.tick && !tick.view);
  assert.deepEqual(decodeUpdate(tick, review), update);
  await act(host, review.turn, { action: "next" });
  const finished = (await read(p)).view;
  assert.equal(finished.history.length, 1);
  const full = encodeUpdate(sync, { view: finished });
  assert.deepEqual(decodeUpdate(full, update), finished);
  const request = {
    ...sync,
    known: { match: finished.match, count: finished.history.length },
  };
  const delta = encodeUpdate(request, { view: finished });
  assert.equal(delta.view?.history.length, 0);
  assert.deepEqual(decodeUpdate(delta, finished), finished);
  const rematch = (await act(host, finished.turn, { action: "lobby" })).view;
  assert.deepEqual(
    decodeUpdate(encodeUpdate(request, { view: rematch }), finished),
    rematch,
  );
});

void test("a lost join response can be retried without taking another seat, even after the host locks the room", async () => {
  const { db, host, code, join, act, read } = await setup();
  const pending = {
    type: "join",
    code,
    name: "Returning player",
    watch: false,
    joinToken: randomBytes(32).toString("hex"),
  } as const;
  const request = () =>
    handlePacket(db, packet.parse(pending), new AbortController().signal);
  const [initial, retry] = await Promise.all([request(), request()]);
  assert.ok(initial && retry && "view" in initial && "view" in retry);
  assert.equal(initial.view.me, retry.view.me);
  assert.equal(initial.token, pending.joinToken);
  assert.equal(initial.token, retry.token);
  assert.equal(initial.view.members.length, 2);
  assert.equal(
    JSON.stringify(await db.get(code)).includes(pending.joinToken),
    false,
  );
  await assert.rejects(join(pending.name), /taken/);
  await act(host, 0, { action: "lock", value: true });
  const again = await request();
  assert.ok(again && "view" in again);
  assert.equal(again.view.me, initial.view.me);
  assert.equal((await read(host)).view.members.length, 2);
  assert.equal(
    packet.safeParse({ ...pending, joinToken: "12345" }).success,
    false,
  );
});

void test("the entire free-for-all room can join and ready up in one burst", async () => {
  const { host, join, act, read } = await setup();
  const settings = await act(host, 0, {
    action: "settings",
    rules: { ...defaultRules, competition: "individual", moderated: false },
  });
  const players = await Promise.all(
    Array.from({ length: ROOM_SIZE - 1 }, (_, i) => join("Player " + i)),
  );
  await Promise.all(
    players.map((p) =>
      act(p, settings.view.turn, { action: "ready", value: true }),
    ),
  );
  const current = (await read(host)).view;
  assert.equal(current.members.length, ROOM_SIZE);
  assert.ok(current.members.every((p) => p.ready && p.seat === "play"));
  await assert.rejects(join("Too late"), /full/);
  const { view } = await act(host, current.turn, { action: "start" });
  assert.equal(view.standings.length, ROOM_SIZE);
});

void test("fresh tiebreaks keep specialist topics and format across packets and never reuse an exposed question", async () => {
  const rules = {
    ...defaultRules,
    kind: "tossup",
    topics: ["biology"],
    packet: "starter/1",
  } as const;
  const filters = { ...rules, topics: [...rules.topics] };
  const deck = await draw(filters, false, []);
  const extra = await draw(filters, true, [], deck);
  assert.equal(deck.length, 2);
  assert.equal(extra.length, 2);
  assert.ok(
    extra.every(
      (r) => r.first.topic === "biology" && !r.bonus && !r.first.bonus,
    ),
  );
  assert.equal(new Set([...deck, ...extra].map((r) => r.first.id)).size, 4);
  await assert.rejects(
    draw(filters, true, [], [...deck, ...extra]),
    /No more fresh/,
  );
});

void test("one subscription per worker fans out a remote commit and aborting a listener leaves peers connected", async () => {
  const { host, join, act, db, code } = await setup();
  const players = await Promise.all(
    Array.from({ length: 8 }, (_, i) => join("Player " + i)),
  );
  await Promise.all(
    players.map((p) => act(p, 0, { action: "ready", value: true })),
  );
  const { view } = await act(host, 0, { action: "start" });
  let reads = 0;
  const worker = {
    ...db,
    get: (key: string, version?: number) => {
      reads++;
      return db.get(key, version);
    },
  };
  const controllers = players.map(() => new AbortController());
  const futures = players.map((p, i) =>
    handlePacket(
      worker,
      {
        type: "sync",
        known: { match: view.match, count: 0 },
        code,
        token: p.token,
        since: view.version,
        shown: 0,
      },
      controllers[i]?.signal ?? AbortSignal.abort(),
    ),
  );
  for (let i = 0; i < 100 && waitingPlayers(worker, code).size < 8; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.equal(waitingPlayers(worker, code).size, 8);
  controllers[0]?.abort();
  assert.equal(waitingPlayers(worker, code).size, 7);
  const winner = players.at(-1);
  assert.ok(winner);
  await act(winner, view.turn, { action: "buzz" });
  const results = await Promise.all(futures);
  assert.equal(results[0], null);
  for (const [index, result] of results.entries()) {
    if (!index) continue;
    assert.ok(result && "view" in result);
    assert.equal(result.view.me, players[index]?.id);
    assert.equal(result.view.buzz?.id, winner.id);
    assert.equal(result.view.solution, null);
  }
  assert.equal(waitingPlayers(worker, code).size, 0);
  assert.ok(reads < players.length);
});

void test("simultaneous player heartbeats touch the room once and never refresh an absent seat", async () => {
  const { host, join, db, code } = await setup();
  const players = await Promise.all(
    Array.from({ length: 8 }, (_, i) => join("Online " + i)),
  );
  const idle = await join("Away", true);
  const row = await db.get(code);
  assert.ok(row);
  const past = Date.now() - 15000;
  for (const member of row.room.members) member.lastSeen = past;
  assert.equal(await db.write(row.room, row.version), true);
  let writes = 0;
  const worker = {
    ...db,
    write: (...args: Parameters<typeof db.write>) => {
      writes++;
      return db.write(...args);
    },
  };
  const current = await Promise.all(
    [...players, host].map((p) =>
      handlePacket(
        worker,
        {
          type: "sync",
          code,
          token: p.token,
          since: -1,
          shown: 0,
        },
        new AbortController().signal,
      ),
    ),
  );
  assert.equal(current.length, 9);
  assert.equal(writes, 1);
  const saved = await db.get(code);
  assert.ok(saved);
  for (const member of saved.room.members) {
    assert.equal(member.lastSeen > past, member.id !== idle.id);
  }
});

void test("client clock estimates exclude server wait, ignore slow outliers and reset on clock changes", () => {
  const clock = estimateClock();
  // Server is 7 seconds ahead. The packet takes 50 ms each way and waits 6 seconds.
  const sample = clockSample(1000, 8050, 14050, 7100);
  assert.equal(sample.travel, 100);
  assert.equal(clock(sample), 7000);
  assert.equal(clock(clockSample(7200, 14270, 14290, 7700)), 7000);
  assert.equal(clock(clockSample(12000, 32010, 32060, 12070)), 20000);
});

void test("a rematch recovers only that seat's final rulings, never the prior packet", async () => {
  const { host, code, join, read, act, db } = await setup();
  const a = await join("Ria");
  const b = await join("Tom");
  const spectator = await join("Sam", true);
  const rules = {
    ...defaultRules,
    competition: "individual" as const,
    moderated: true,
  };
  const lobby = await act(host, 0, { action: "settings", rules });
  const turn = lobby.view.turn;
  await act(a, turn, { action: "ready", value: true });
  await act(b, turn, { action: "ready", value: true });
  const started = await act(host, turn, { action: "start" });
  const buzz1 = await act(a, started.view.turn, { action: "buzz" });
  const miss = await act(host, buzz1.view.turn, {
    action: "rule",
    verdict: "incorrect",
  });
  const buzz2 = await act(b, miss.view.turn, { action: "buzz" });
  const review = await act(host, buzz2.view.turn, {
    action: "rule",
    verdict: "correct",
  });
  const end = await act(host, review.view.turn, { action: "finish" });
  const rematch = await act(host, end.view.turn, { action: "lobby" });
  assert.equal(rematch.view.history.length, 0);
  assert.equal(JSON.stringify(rematch.view).includes("0.25"), false);
  assert.equal((await read(spectator)).recovered, undefined);
  assert.equal((await read(host)).recovered, undefined);
  const { recovered } = await read(b);
  assert.equal(recovered?.length, 1);
  assert.equal(recovered[0]?.outcome, "correct");
  assert.equal(recovered[0].competition, "individual");
  assert.equal(recovered[0].session, started.view.match);
  assert.ok(!JSON.stringify(recovered).includes(a.id));
  const sync = (match: string, count: number) =>
    handlePacket(
      db,
      {
        type: "sync",
        code,
        token: a.token,
        since: started.view.version,
        shown: 0,
        known: { match, count },
      },
      new AbortController().signal,
    );
  const lagging = await sync(started.view.match, 0);
  assert.ok(lagging && "view" in lagging);
  assert.equal(lagging.recovered?.length, 1);
  assert.equal(lagging.recovered[0]?.outcome, "incorrect");
  assert.deepEqual(lagging.recovered, (await read(a)).recovered);
  for (const request of [sync(started.view.match, 1), sync("", 0)]) {
    const caughtUp = await request;
    assert.ok(caughtUp && "view" in caughtUp);
    assert.equal(caughtUp.recovered, undefined);
  }
});

void test("shared review starts once without another draw and a rejoin hides active and queued keys", async () => {
  const { host, code, join, read, act, db } = await setup([
    {
      first: card("first"),
      bonus: card("second", { bonus: true, answer: "hidden bonus" }),
    },
    { first: card("third", { answer: "hidden toss-up" }) },
  ]);
  const player = await join("Nico");
  const spectator = await join("Sam", true);
  await act(player, 0, { action: "ready", value: true });
  const { view: start } = await act(host, 0, { action: "start" });
  const { view: buzz } = await act(player, start.turn, { action: "buzz" });
  const { view: win } = await act(host, buzz.turn, {
    action: "rule",
    verdict: "correct",
  });
  const { view: bonus } = await act(host, win.turn, { action: "next" });
  const { view: miss } = await act(host, bonus.turn, {
    action: "rule",
    verdict: "incorrect",
  });
  const { view: third } = await act(host, miss.turn, { action: "next" });
  const { view: lastBuzz } = await act(player, third.turn, { action: "buzz" });
  const { view: wrong } = await act(host, lastBuzz.turn, {
    action: "rule",
    verdict: "incorrect",
  });
  const { view: end } = await act(host, wrong.turn, { action: "next" });
  assert.equal(end.phase, "finished");
  const id = randomUUID();
  const { view: lobby } = await act(
    host,
    end.turn,
    { action: "practiceTogether" },
    id,
  );
  const { view: duplicate } = await act(
    host,
    end.turn,
    { action: "practiceTogether" },
    id,
  );
  assert.equal(duplicate.version, lobby.version);
  assert.deepEqual(lobby.reviewSet, { tossups: 1, bonuses: 1 });
  assert.equal(lobby.history.length, 0);
  assert.equal((await read(spectator)).recovered, undefined);
  await assert.rejects(act(host, end.turn, { action: "lobby" }), /moved on/);
  await assert.rejects(act(host, lobby.turn, { action: "start" }), /ready/);
  await act(player, lobby.turn, { action: "ready", value: true });
  const go: Packet = {
    type: "act",
    code,
    token: host.token,
    command: { action: "start" },
    requestId: randomUUID(),
    turn: lobby.turn,
  };
  const run = () =>
    handlePacket(db, go, new AbortController().signal, () => {
      throw new Error("Review requested a new packet");
    });
  const [one, two] = await Promise.all([run(), run()]);
  assert.ok(one && "view" in one && two && "view" in two);
  const retry = one.view;
  assert.equal(retry.match, two.view.match);
  assert.notEqual(retry.match, start.match);
  assert.equal(retry.solution?.id, "second");
  const resumed = await read(player);
  assert.equal(resumed.view.solution, null);
  assert.equal(resumed.view.prompt?.prompt, "");
  assert.equal(resumed.view.count, 2);
  assert.deepEqual(
    resumed.recovered?.map((a) => a.question.id),
    ["first"],
  );
  assert.doesNotMatch(
    JSON.stringify(resumed),
    /question second|hidden bonus|question third|hidden toss-up/,
  );
  const { view: review } = await act(host, retry.turn, {
    action: "rule",
    verdict: "correct",
  });
  const { view: next } = await act(host, review.turn, { action: "next" });
  const later = await read(player);
  assert.deepEqual(
    later.recovered?.map((a) => a.question.id),
    ["first", "second"],
  );
  assert.doesNotMatch(JSON.stringify(later), /question third|hidden toss-up/);
  const { view: retryBuzz } = await act(player, next.turn, { action: "buzz" });
  const { view: right } = await act(host, retryBuzz.turn, {
    action: "rule",
    verdict: "correct",
  });
  const { view: final } = await act(host, right.turn, { action: "next" });
  assert.deepEqual(final.scores, { A: 14, B: 0 });
  assert.equal(final.history.length, 2);
  const caughtUp = await handlePacket(
    db,
    {
      type: "sync",
      code,
      token: player.token,
      shown: 0,
      since: later.view.version,
      known: { match: retry.match, count: 1 },
    },
    new AbortController().signal,
  );
  assert.ok(caughtUp && "view" in caughtUp);
  assert.deepEqual(
    caughtUp.recovered?.map((a) => a.question.id),
    ["first", "second", "third"],
  );
  assert.ok(caughtUp.recovered.every((a) => a.session === start.match));
  assert.equal(caughtUp.recovered.at(-1)?.outcome, "incorrect");
  assert.equal(caughtUp.view.history[0]?.rulings[0]?.correct, true);
  assert.equal((await read(spectator)).recovered, undefined);
});

void test("voice requests require a current seat, share one start and reject stale or paused turns", async () => {
  const { host, act, db, code, read, join } = await setup();
  const settings = await act(host, 0, {
    action: "settings",
    rules: { ...defaultRules, reading: "audio" },
  });
  const player = await join("Ria");
  await act(player, settings.view.turn, { action: "ready", value: true });
  const { view: turn } = await act(host, settings.view.turn, {
    action: "start",
  });
  const input = { token: host.token, code, turn: turn.turn };
  assert.equal(turn.readEnd, null);
  assert.equal(turn.deadline, null);
  assert.equal(turn.prompt?.prompt, "");
  await assert.rejects(act(player, turn.turn, { action: "buzz" }), /locked/);
  const recording = { bytes: Uint8Array.of(1, 2, 3), ms: 9000 };
  let calls = 0;
  const render = () => {
    calls++;
    return Promise.resolve(recording);
  };
  await assert.rejects(
    roomAudio(db, { ...input, token: randomUUID() }, render),
    /seat/,
  );
  await assert.rejects(
    roomAudio(db, { ...input, turn: input.turn + 1 }, render),
    /finished/,
  );
  assert.equal(calls, 0);
  const clips = await Promise.all(
    [host, player].map((p) =>
      roomAudio(db, { ...input, token: p.token }, render),
    ),
  );
  assert.deepEqual(clips, [recording, recording]);
  const live = (await read(host)).view;
  assert.equal(live.readEnd, live.started + recording.ms);
  assert.equal(live.deadline, live.started + recording.ms + 5000);
  assert.equal(live.version, turn.version + 1);
  assert.equal(JSON.stringify(live).includes("answer to question"), false);
  await assert.rejects(
    roomAudio(db, input, async () => {
      await act(host, live.turn, { action: "pause" });
      return recording;
    }),
    /finished/,
  );
  const paused = (await read(player)).view;
  await assert.rejects(
    roomAudio(db, { ...input, turn: paused.turn }, render),
    /finished/,
  );
});
