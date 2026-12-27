import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";

import type { Attempt } from "../../lib/progress";
import type { Question } from "../../lib/questions";
import type { AudioRequest, Packet } from "../../lib/room/protocol";
import type { Member, Round, Rules, View } from "../../lib/room/types";
import type { Recording } from "../speech";
import type { Room } from "./state";
import type { RecordRow, RoomStore } from "./store";
import { isRound, promptKey } from "../../lib/questions";
import { readingSpeed } from "../../lib/reading";
import { personalAttempts } from "../../lib/room/results";
import { audioRoom, needsRecording, ROOM_SIZE } from "../../lib/room/types";
import { getPairs, getPool, isStarter } from "../bank";
import { applyCommand, mayStart } from "./commands";
import { expire, scheduleRecording } from "./match";
import { check, current, join, member, newRoom, RoomError } from "./state";
import { nextUpdate, snapshot } from "./view";
import { publish, waitForChange, waitingPlayers } from "./watch";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const code = () =>
  Array.from({ length: 6 }, () =>
    alphabet.charAt(randomInt(alphabet.length)),
  ).join("");
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const heartbeat = 10000;

function identity(name: string, token = randomBytes(32).toString("base64url")) {
  const player: Member = {
    id: randomUUID(),
    name,
    seat: "watch",
    ready: false,
    lastSeen: Date.now(),
  };
  return { player, token, key: digest(token) };
}

function seatId(room: Room, key: string) {
  return Object.keys(room.keys).find((id) => room.keys[id] === key);
}

function authorized(room: Room, token: string) {
  const id = seatId(room, digest(token));
  check(id, "Your seat has expired or was removed. Join the room again.", 401);
  return member(room, id);
}

export async function draw(
  rules: Rules,
  tieBreak: boolean,
  exclude: string[],
  played: Round[] = [],
): Promise<Round[]> {
  if (tieBreak) {
    // A completed packet usually has no toss-ups left. Keep topic and
    // format restrictions and take fresh questions from other rounds.
    const used = new Set(played.map((r) => promptKey(r.first)));
    const pool = await getPool(
      { ...rules, kind: "tossup", packet: undefined },
      played.map((r) => r.first.id),
    );
    const fresh = pool.filter((q) => !used.has(promptKey(q)));
    check(
      fresh.length,
      "No more fresh toss-ups match these topics and format. Start a rematch to change the filters.",
    );
    return fresh
      .slice(0, Math.min(5, 60 - played.length))
      .map((first) => ({ first }));
  }
  if (isRound(rules.packet)) exclude = [];
  if (rules.kind === "bonus") {
    let pool = await getPool(rules, exclude);
    if (pool.length < rules.count && exclude.length) {
      const rest = await getPool(rules, []);
      pool = pool.concat(rest.filter((q) => !pool.some((p) => p.id === q.id)));
    }
    return pool.slice(0, rules.count).map((first) => ({ first }));
  }
  const pairs = await getPairs(
    rules,
    rules.count,
    rules.kind === "both",
    exclude,
  );
  return pairs.map(({ tossup, bonus }) => ({ first: tossup, bonus }));
}

async function save(db: RoomStore, row: RecordRow) {
  if (!(await db.write(row.room, row.version))) return false;
  row.version++;
  publish(db, row);
  return true;
}

async function refresh(db: RoomStore, code: string) {
  for (let i = 0; i < ROOM_SIZE + 4; i++) {
    const row = await db.get(code);
    check(row, "Room not found. Check the code or create a new room.", 404);
    const now = Date.now();
    let changed = false;
    while (expire(row.room, now)) changed = true;
    if (!changed || (await save(db, row))) return row;
  }
  throw new RoomError("Room busy. Please retry.", 503);
}

// Concurrent refresh requests can share one in-flight read. Never reuse
// a settled snapshot or share mutable state between commands.
const reads = new WeakMap<RoomStore, Map<string, Promise<RecordRow>>>();
async function initialSync(db: RoomStore, code: string) {
  const active = reads.get(db) ?? new Map<string, Promise<RecordRow>>();
  reads.set(db, active);
  let pending = active.get(code);
  if (!pending) {
    pending = refresh(db, code).finally(() => active.delete(code));
    active.set(code, pending);
  }
  return structuredClone(await pending);
}

// The client names only its current turn. It cannot ask for an arbitrary
// question, the next bonus, or an uninterrupted replay after a buzz.
export async function roomAudio(
  db: RoomStore,
  data: AudioRequest,
  read: (question: Question, speed: number) => Promise<Recording>,
) {
  function live(room: Room) {
    authorized(room, data.token);
    const s = room.state;
    check(
      audioRoom(s) &&
        s.turn === data.turn &&
        !s.paused &&
        !s.buzz &&
        (s.phase === "open" || s.phase === "answer") &&
        (s.readEnd === null ||
          (s.readEnd > s.started && Date.now() < s.readEnd)),
      "This reading has finished.",
    );
    return current(room);
  }
  const { room } = await initialSync(db, data.code);
  const question = live(room);
  const audio = await read(question, readingSpeed(room.state.rules));
  // Recheck the seat and turn after inference. A pause, void, host
  // change or another listener may have committed while we were waiting.
  for (let i = 0; i < ROOM_SIZE + 4; i++) {
    const row = await initialSync(db, data.code);
    live(row.room);
    if (!needsRecording(row.room.state)) return audio;
    scheduleRecording(row.room, Date.now(), audio.ms);
    if (await save(db, row)) return audio;
  }
  throw new RoomError("The room is busy. Please try again.", 503);
}

// A reconnect normally recovers a player's last results, including their keys.
// In a shared review some of those questions are back in play. Delay those
// results until the keys have been shown, then catch up on the final sync.
function recoverAttempts(
  room: Room,
  player: string,
  known: Extract<Packet, { type: "sync" }>["known"],
) {
  const last = room.recent;
  if (!last) return;
  const s = room.state;
  const finishedReview =
    s.reviewSet &&
    s.phase === "finished" &&
    known?.match === s.match &&
    known.count < room.history.length;
  if (
    known &&
    !finishedReview &&
    (known.match !== last.match || known.count >= last.history.length)
  )
    return;
  let history = last.history;
  if (s.reviewSet && s.phase !== "lobby" && s.phase !== "finished") {
    // Every retry is a standalone round, including a missed earned bonus.
    const pending = new Set(
      room.deck
        .slice(s.index + Number(s.phase === "review"))
        .map((r) => r.first.id),
    );
    history = history.filter((row) => !pending.has(row.question.id));
  }
  return personalAttempts(last.match, last.competition, history, player);
}

interface PendingUpdate {
  ids: Set<string>;
  result: Promise<RecordRow>;
}

const pendingUpdates = new WeakMap<RoomStore, Map<string, PendingUpdate>>();

// A group of clients often reaches a heartbeat or the same question deadline
// together. Commit their presence and any expiration in one conditional write.
async function maintain(db: RoomStore, row: RecordRow, id: string) {
  const code = row.room.state.code;
  const key = code + "-" + row.version;
  const updates = pendingUpdates.get(db) ?? new Map<string, PendingUpdate>();
  pendingUpdates.set(db, updates);
  const pending = updates.get(key);
  if (pending) {
    pending.ids.add(id);
    return structuredClone(await pending.result);
  }
  const ids = waitingPlayers(db, code);
  ids.add(id);
  const result = Promise.resolve()
    .then(async () => {
      const now = Date.now();
      for (const player of row.room.members) {
        if (ids.has(player.id)) player.lastSeen = now;
      }
      while (expire(row.room, now)) {
        /* Expire successive offline turns. */
      }
      return (await save(db, row)) ? row : refresh(db, code);
    })
    .finally(() => updates.delete(key));
  updates.set(key, { ids, result });
  return structuredClone(await result);
}

async function sync(
  db: RoomStore,
  data: Extract<Packet, { type: "sync" }>,
  signal: AbortSignal,
) {
  const end = Date.now() + 7000;
  let row = await initialSync(db, data.code);
  while (!signal.aborted) {
    const now = Date.now();
    const me = authorized(row.room, data.token);
    const { paused, deadline } = row.room.state;
    if (
      now - me.lastSeen >= heartbeat ||
      (paused === null && deadline !== null && now >= deadline)
    ) {
      row = await maintain(db, row, me.id);
      continue;
    }
    const next = nextUpdate(row.room, data.shown, now);
    if (row.version !== data.since || now >= next || now >= end) {
      const view = snapshot(row.room, me.id, row.version, Date.now());
      const recovered = recoverAttempts(row.room, me.id, data.known);
      if (recovered?.length) return { view, recovered };
      return { view };
    }
    const committed = await waitForChange(
      db,
      row,
      me.id,
      Math.min(next, end),
      signal,
    );
    if (committed) row = committed;
  }
  return null;
}

export async function handlePacket(
  db: RoomStore,
  data: Packet,
  signal: AbortSignal,
  getDeck = draw,
): Promise<
  { view: View; token?: string; recovered?: Attempt[] } | { left: true } | null
> {
  if (data.type === "create") {
    await db.cleanup();
    const user = identity(data.name);
    for (let i = 0; i < 5; i++) {
      const room = newRoom(
        code(),
        user.player,
        user.key,
        data.rules,
        isStarter,
      );
      if (await db.write(room, 0)) {
        return {
          token: user.token,
          view: snapshot(room, user.player.id, 1, Date.now()),
        };
      }
    }
    throw new RoomError("Couldn’t allocate a room code. Try again.", 503);
  }
  if (data.type === "sync") return sync(db, data, signal);
  let deck: Round[] | undefined;
  for (let i = 0; i < ROOM_SIZE + 4; i++) {
    const row = await refresh(db, data.code);
    const { room } = row;
    if (data.type === "join") {
      const user = identity(data.name, data.joinToken);
      // If the original response was lost, a retry authenticates the same
      // seat, including when the host locked the room in the meantime.
      const existing = seatId(room, user.key);
      if (existing) {
        check(
          member(room, existing).name === data.name,
          "Rejoin with your original name.",
        );
        return {
          token: user.token,
          view: snapshot(room, existing, row.version, Date.now()),
        };
      }
      join(room, user.player, user.key, data.watch);
      if (!(await save(db, row))) continue;
      return {
        token: user.token,
        view: snapshot(room, user.player.id, row.version, Date.now()),
      };
    }
    const me = authorized(room, data.token);
    const cmd = data.command;
    const requestKey = me.id + ":" + data.requestId;
    if (room.requests.includes(requestKey)) {
      return { view: snapshot(room, me.id, row.version, Date.now()) };
    }
    const buzzing =
      cmd.action === "activity" &&
      data.turn === room.state.turn - 1 &&
      room.state.phase === "answer" &&
      room.state.buzz?.id === me.id &&
      room.state.recognizedAt === null;
    check(
      data.turn === room.state.turn || buzzing || cmd.action === "leave",
      "Play has moved on. Check the current turn.",
    );
    if (cmd.action === "start" || cmd.action === "tieBreak") {
      const tie = cmd.action === "tieBreak";
      mayStart(room, me, tie, Date.now());
      if (!room.state.reviewSet)
        deck ??= await getDeck(room.state.rules, tie, room.previous, room.deck);
    }
    const now = Date.now();
    // A deadline can pass between the read and this action, including on a CAS retry.
    if (expire(room, now)) {
      await save(db, row);
      continue;
    }
    me.lastSeen = now;
    applyCommand(room, me, cmd, now, deck, randomUUID());
    room.requests = [...room.requests.slice(-63), requestKey];
    if (!(await save(db, row))) continue;
    if (cmd.action === "leave") return { left: true };
    return { view: snapshot(room, me.id, row.version, Date.now()) };
  }
  throw new RoomError("Room busy. Please retry.", 503);
}
