import type { RecordRow, RoomStore } from "./store";

interface Listener {
  id: string;
  until: number;
  wake: (row?: RecordRow) => void;
  fail: (cause: unknown) => void;
}

interface Channel {
  current: RecordRow;
  listeners: Set<Listener>;
  timer?: ReturnType<typeof setTimeout>;
  scheduled: number;
  checking: boolean;
}

// One version poll per active room on this worker. Each client keeps its
// own next reading update, timeout and cancellation. The last disconnect
// drops both the timer and the reference to the packet.
const channels = new WeakMap<RoomStore, Map<string, Channel>>();

export function waitingPlayers(db: RoomStore, code: string) {
  const waiting = channels.get(db)?.get(code)?.listeners;
  return new Set(Array.from(waiting ?? [], (w) => w.id));
}

export function publish(db: RoomStore, row: RecordRow) {
  const channel = channels.get(db)?.get(row.room.state.code);
  if (channel && channel.current.version < row.version) {
    for (const listener of channel.listeners) listener.wake(row);
  }
}

function schedule(db: RoomStore, channel: Channel) {
  if (channel.checking || !channel.listeners.size) return;
  const { phase } = channel.current.room.state;
  const now = Date.now();
  let checkAt = now + (phase === "open" || phase === "answer" ? 250 : 750);
  for (const listener of channel.listeners)
    checkAt = Math.min(checkAt, listener.until);
  if (channel.scheduled <= checkAt) return;
  clearTimeout(channel.timer);
  channel.scheduled = checkAt;
  channel.timer = setTimeout(
    () => void poll(db, channel),
    Math.max(0, checkAt - now),
  );
}

async function poll(db: RoomStore, channel: Channel) {
  channel.checking = true;
  channel.scheduled = Infinity;
  try {
    const { version, room } = channel.current;
    const change = await db.get(room.state.code, version);
    const now = Date.now();
    for (const listener of channel.listeners) {
      if (change) listener.wake(change);
      else if (now >= listener.until) listener.wake();
    }
  } catch (cause) {
    for (const listener of channel.listeners) listener.fail(cause);
  } finally {
    channel.checking = false;
    schedule(db, channel);
  }
}

export function waitForChange(
  db: RoomStore,
  row: RecordRow,
  id: string,
  until: number,
  signal: AbortSignal,
) {
  const code = row.room.state.code;
  const rooms = channels.get(db) ?? new Map<string, Channel>();
  channels.set(db, rooms);
  // Another sync may have seen a commit made on a different worker.
  publish(db, row);
  const channel: Channel = rooms.get(code) ?? {
    current: structuredClone(row),
    listeners: new Set(),
    scheduled: Infinity,
    checking: false,
  };
  if (channel.current.version > row.version)
    return Promise.resolve(structuredClone(channel.current));
  rooms.set(code, channel);
  return new Promise<RecordRow | undefined>((resolve, reject) => {
    function disconnect() {
      signal.removeEventListener("abort", abort);
      channel.listeners.delete(listener);
      if (!channel.listeners.size) {
        clearTimeout(channel.timer);
        rooms.delete(code);
      }
    }
    const listener: Listener = {
      id,
      until,
      wake(change) {
        disconnect();
        resolve(change ? structuredClone(change) : undefined);
      },
      fail(cause) {
        disconnect();
        reject(
          cause instanceof Error
            ? cause
            : new Error("Could not refresh the room."),
        );
      },
    };
    const abort = () => listener.wake();
    channel.listeners.add(listener);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    else schedule(db, channel);
  });
}
