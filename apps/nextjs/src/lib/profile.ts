"use client";

import type { DBSchema, IDBPDatabase } from "idb";
import { useSyncExternalStore } from "react";
import { openDB } from "idb";
import { toast } from "sonner";

import type { Attempt, Preset, Profile, QuestionReport } from "./progress";
import type { Question } from "./questions";

interface HistoryDB extends DBSchema {
  attempts: { key: string; value: Attempt; indexes: { at: number } };
  saved: { key: string; value: Question };
  hidden: { key: string; value: Question };
  presets: { key: string; value: Preset };
  reports: { key: string; value: QuestionReport };
}

const stores = ["attempts", "saved", "hidden", "presets", "reports"] as const;
const empty: Profile = { attempts: [], saved: [], hidden: [] };
let current: Profile | null = null;
let volatile = false;
let database: Promise<IDBPDatabase<HistoryDB>> | undefined;
let channel: BroadcastChannel | undefined;
let revision = 0;
let readId = 0;
type Change =
  | { kind: "attempts"; items: Attempt[] }
  | {
      kind: "mark";
      list: "saved" | "hidden";
      question: Question;
      remove: boolean;
    }
  | { kind: "presets"; item: Preset; remove: boolean }
  | { kind: "reports"; item: QuestionReport; remove: boolean }
  | { kind: "clear" };

// A page can unload before an IndexedDB transaction commits. Mirror only
// in-flight operations in this tab so a refresh can finish them in order.
// They use stable keys and can safely run a second time.
const pendingKey = "scibo.progress.pending.v1";
type Pending = Change & { cleared?: number };
const pending = new Set<Pending>();

function checkpoint() {
  try {
    if (pending.size)
      sessionStorage.setItem(pendingKey, JSON.stringify([...pending]));
    else sessionStorage.removeItem(pendingKey);
  } catch {
    /* IndexedDB still works without session storage. */
  }
}

async function apply(db: IDBPDatabase<HistoryDB>, change: Change) {
  switch (change.kind) {
    case "reports":
    case "presets":
      return change.remove
        ? db.delete(change.kind, change.item.id)
        : db.put(change.kind, change.item);
    case "mark":
      return change.remove
        ? db.delete(change.list, change.question.id)
        : db.put(change.list, change.question);
    case "attempts": {
      const tx = db.transaction("attempts", "readwrite");
      await Promise.all([tx.done, ...change.items.map((a) => tx.store.put(a))]);
      return;
    }
    case "clear": {
      const tx = db.transaction(stores, "readwrite");
      await Promise.all([
        tx.done,
        ...stores.map((name) => tx.objectStore(name).clear()),
      ]);
    }
  }
}

async function recover(db: IDBPDatabase<HistoryDB>) {
  let changes: Pending[];
  try {
    changes = JSON.parse(
      sessionStorage.getItem(pendingKey) ?? "[]",
    ) as Pending[];
    if (!Array.isArray(changes) || !changes.length) return db;
  } catch {
    return db;
  }
  // A different tab may have cleared the profile while this tab was closed.
  try {
    for (const change of changes) {
      if ((change.cleared ?? 0) === clearedAt()) await apply(db, change);
    }
  } catch {
    // A quota failure on a pending write shouldn't hide the rest of the
    // database. Keep the journal for a later retry and allow backups.
    volatile = true;
    return db;
  }
  checkpoint();
  channel?.postMessage("refresh");
  return db;
}
const listeners = new Set<() => void>();

function emit(profile: Profile) {
  current = profile;
  revision++;
  for (const listener of listeners) listener();
}

async function load() {
  const start = revision;
  const read = ++readId;
  try {
    database ??= openDB<HistoryDB>("scibo-practice", 2, {
      upgrade(db, version) {
        if (version < 1) {
          db.createObjectStore("attempts", { keyPath: "id" }).createIndex(
            "at",
            "at",
          );
          db.createObjectStore("saved", { keyPath: "id" });
          db.createObjectStore("hidden", { keyPath: "id" });
        }
        if (version < 2) {
          db.createObjectStore("presets", { keyPath: "id" });
          db.createObjectStore("reports", { keyPath: "id" });
        }
      },
      blocked() {
        toast.info(
          "Close older Scibo tabs to finish updating local practice storage.",
          { id: "profile-update", duration: Infinity },
        );
      },
      blocking(_old, _next, event) {
        (event.target as IDBDatabase).close();
        toast.info("Reload this tab to use the latest version of Scibo.", {
          duration: Infinity,
        });
      },
    })
      .then(recover)
      .finally(() => toast.dismiss("profile-update"));
    const db = await database;
    const [attempts, saved, hidden, presets, reports] = await Promise.all([
      db.getAllFromIndex("attempts", "at"),
      db.getAll("saved"),
      db.getAll("hidden"),
      db.getAll("presets"),
      db.getAll("reports"),
    ]);
    if (read !== readId) return;
    // A local write may have overlapped a refresh from a different tab.
    // Read behind the write to capture both changes, including for backups.
    if (revision !== start) {
      void load();
      return;
    }
    emit({ attempts, saved, hidden, presets, reports });
  } catch {
    volatile = true;
    emit(current ?? empty);
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!current && !database) void load();
  if (!channel && typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel("scibo-progress");
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (
        typeof data === "number" &&
        Number.isSafeInteger(data) &&
        data > lastClear
      ) {
        lastClear = data;
        if (volatile) {
          pending.clear();
          checkpoint();
          emit(empty);
        }
      }
      if (!volatile) void load();
    };
  }
  return () => {
    listeners.delete(listener);
  };
}

export function useProfile() {
  const profile = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  return { profile, volatile };
}

async function commit(change: Change) {
  if (!database || (volatile && change.kind !== "clear")) return;
  if (change.kind === "clear") pending.clear();
  const entry = { ...change, cleared: clearedAt() };
  pending.add(entry);
  checkpoint();
  try {
    const db = await database;
    if (entry.cleared === clearedAt()) await apply(db, entry);
    pending.delete(entry);
    if (change.kind === "clear" && volatile) {
      volatile = false;
      emit({ ...(current ?? empty) });
    }
    checkpoint();
    channel?.postMessage(change.kind === "clear" ? entry.cleared : "refresh");
  } catch {
    volatile = true;
    if (change.kind === "clear")
      toast.error("Couldn’t clear stored data. Reload to try again.");
    emit({ ...(current ?? empty) });
  }
}

export function markQuestion(list: "saved" | "hidden", question: Question) {
  if (!current) return false;
  const prev = current;
  const removing = prev[list].some((q) => q.id === question.id);
  emit({
    ...prev,
    [list]: removing
      ? prev[list].filter((q) => q.id !== question.id)
      : [...prev[list], question],
  });
  void commit({ kind: "mark", list, question, remove: removing });
  return !removing;
}

// A completed turn has one stable id. A rejoin, refresh or changed ruling
// updates that attempt rather than incrementing every total a second time.
export function recordAttempts(items: Attempt[]) {
  if (!items.length || !current) return;
  const updates = new Map(items.map((item) => [item.id, item]));
  const prior = current.attempts.filter((a) => !updates.has(a.id));
  const attempts = [...prior, ...updates.values()].sort((a, b) => a.at - b.at);
  emit({ ...current, attempts });
  void commit({ kind: "attempts", items: [...updates.values()] });
}

export function savePreset(item: Preset, remove = false) {
  if (!current) return;
  const presets = (current.presets ?? []).filter((p) => p.id !== item.id);
  if (!remove) presets.push(item);
  emit({ ...current, presets });
  void commit({ kind: "presets", item, remove });
}

export function saveReport(item: QuestionReport, remove = false) {
  if (!current) return;
  const reports = (current.reports ?? []).filter((r) => r.id !== item.id);
  if (!remove) reports.push(item);
  emit({ ...current, reports });
  void commit({ kind: "reports", item, remove });
}

// All lists share one transaction. A conflict with another tab or
// running out of storage leaves the original profile intact.
export async function importProfile(items: Profile) {
  if (!current || !database || volatile)
    throw new Error("Storage unavailable.");
  const db = await database;
  const tx = db.transaction(stores, "readwrite");
  await Promise.all([
    tx.done,
    ...items.attempts.map((a) => tx.objectStore("attempts").add(a)),
    ...items.saved.map((q) => tx.objectStore("saved").add(q)),
    ...items.hidden.map((q) => tx.objectStore("hidden").add(q)),
    ...(items.presets ?? []).map((p) => tx.objectStore("presets").add(p)),
    ...(items.reports ?? []).map((r) => tx.objectStore("reports").add(r)),
  ]);
  channel?.postMessage("refresh");
  await load();
}

// Reconnecting to a finished room must not restore deliberately cleared
// scores. Remember only the deletion time, without a match or player ID.
const clearedKey = "scibo.progress.cleared.v1";
let lastClear = 0;

export function clearedAt() {
  try {
    return Math.max(lastClear, Number(localStorage.getItem(clearedKey)) || 0);
  } catch {
    return lastClear;
  }
}

export function clearProfile() {
  lastClear = Math.max(Date.now(), clearedAt() + 1);
  try {
    localStorage.setItem(clearedKey, String(lastClear));
  } catch {
    /* The current tab still has the cutoff. */
  }
  emit(empty);
  void commit({ kind: "clear" });
}
