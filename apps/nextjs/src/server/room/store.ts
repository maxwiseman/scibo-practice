import { mkdir } from "node:fs/promises";
import path from "node:path";

import { sql } from "@scibo/db";
import { openLocalRooms, openPracticeDb } from "@scibo/db/practice";

import type { Room } from "./state";
import { env } from "../../env";

const LIFETIME = 12 * 60 * 60 * 1000;
export interface RecordRow {
  version: number;
  room: Room;
}

export interface RoomStore {
  get: (code: string, since?: number) => Promise<RecordRow | null>;
  write: (room: Room, version: number) => Promise<boolean>;
  cleanup: () => Promise<void>;
}

// Version 0 means insert-only. A competing buzz cannot overwrite a committed
// winner: exactly one conditional UPDATE can match the previous version.
export function postgresStore(
  db: ReturnType<typeof openPracticeDb>,
): RoomStore {
  // Avoid transferring the whole packet on every poll. Postgres validates
  // the version and expiry on every read, even if a local copy is available.
  const cached = new Map<string, RecordRow & { expiry: number }>();
  return {
    async get(code, since = -1) {
      const prior = cached.get(code);
      const result = await db.execute<{
        version: number;
        expiry: string;
        room: Room | null;
      }>(sql`
        select version, expires_at as expiry,
          case when version = ${prior?.version ?? -1} and expires_at = ${prior?.expiry ?? -1}
            then null else contents end as room
        from scibo_practice_room
        where code = ${code} and version <> ${since} and expires_at > ${Date.now()}`);
      const row = result.rows[0];
      if (!row) return null;
      const room = row.room ?? prior?.room;
      if (!room) throw new Error("Invalid room record.");
      if (row.room) {
        if (cached.size >= 32) cached.delete(cached.keys().next().value ?? "");
        cached.set(code, {
          version: row.version,
          expiry: Number(row.expiry),
          room,
        });
      }
      return { version: row.version, room: structuredClone(room) };
    },
    async write(room, version) {
      const code = room.state.code;
      const contents = JSON.stringify(room);
      const expiry = room.members.length ? Date.now() + LIFETIME : 0;
      const result = await db.execute(
        version === 0
          ? sql`
        insert into scibo_practice_room(code, version, contents, expires_at)
        values (${code}, 1, ${contents}::jsonb, ${expiry})
        on conflict (code) do nothing returning version`
          : sql`update scibo_practice_room set version = version + 1,
          contents = ${contents}::jsonb, expires_at = ${expiry}
        where code = ${code} and version = ${version} and expires_at > ${Date.now()}
        returning version`,
      );
      return result.rows.length === 1;
    },
    async cleanup() {
      for (const [key, row] of cached)
        if (row.expiry <= Date.now()) cached.delete(key);
      await db.execute(
        sql`delete from scibo_practice_room where expires_at <= ${Date.now()}`,
      );
    },
  };
}

export async function localStore(url: string): Promise<RoomStore> {
  const db = await openLocalRooms(url);
  await db.execute("pragma busy_timeout = 5000");
  await db.execute("pragma journal_mode = WAL");
  await db.execute(
    "create table if not exists scibo_practice_room (code text primary key, version integer not null, contents text not null, expires_at integer not null)",
  );
  return {
    async get(code, since = -1) {
      const result = await db.execute({
        sql: "select version, contents from scibo_practice_room where code = ? and version <> ? and expires_at > ?",
        args: [code, since, Date.now()],
      });
      const row = result.rows[0];
      if (!row) return null;
      if (typeof row.contents !== "string")
        throw new Error("Invalid room record.");
      return {
        version: Number(row.version),
        room: JSON.parse(row.contents) as Room,
      };
    },
    async write(room, version) {
      const code = room.state.code;
      const contents = JSON.stringify(room);
      const expiry = room.members.length ? Date.now() + LIFETIME : 0;
      const result = await db.execute(
        version === 0
          ? {
              sql: "insert or ignore into scibo_practice_room(code, version, contents, expires_at) values(?, 1, ?, ?)",
              args: [code, contents, expiry],
            }
          : {
              sql: "update scibo_practice_room set version = version + 1, contents = ?, expires_at = ? where code = ? and version = ? and expires_at > ?",
              args: [contents, expiry, code, version, Date.now()],
            },
      );
      return result.rowsAffected === 1;
    },
    async cleanup() {
      await db.execute({
        sql: "delete from scibo_practice_room where expires_at <= ?",
        args: [Date.now()],
      });
    },
  };
}

async function connect() {
  const url = env.ROOM_DATABASE_URL ?? env.DATABASE_URL;
  if (url && !url.startsWith("file:")) {
    const db = openPracticeDb(url);
    // A pre-provisioned table works with a DML-only runtime role.
    try {
      await db.execute(sql`select version from scibo_practice_room limit 0`);
    } catch (error) {
      const cause = error instanceof Error ? error.cause : null;
      if (
        !(
          cause instanceof Error &&
          "code" in cause &&
          cause.code === "42P01"
        ) &&
        !(error instanceof Error && "code" in error && error.code === "42P01")
      )
        throw error;
      await db.execute(sql`create table if not exists scibo_practice_room (
        code text primary key, version integer not null, contents jsonb not null, expires_at bigint not null
      )`);
    }
    return postgresStore(db);
  }
  if (env.VERCEL)
    throw new Error("A shared room database is required on Vercel.");
  if (url) return localStore(url);
  const dir = path.join(process.cwd(), ".cache");
  await mkdir(dir, { recursive: true });
  return localStore("file:" + path.join(dir, "practice-rooms.db"));
}

// The command and recording endpoints must use the same in-memory
// database even when Next bundles them into separate modules.
const shared = globalThis as typeof globalThis & {
  sciboStore?: Promise<RoomStore>;
};
export function roomStore() {
  shared.sciboStore ??= connect().catch((error: unknown) => {
    shared.sciboStore = undefined;
    throw error;
  });
  return shared.sciboStore;
}
