import assert from "node:assert/strict";
import { test } from "node:test";

import { additions, parseProfile, serializeProfile } from "../src/lib/backup";
import { starter } from "../src/server/starter";
import { attempt, card, history } from "./fixtures";

void test("profile backups round-trip all practice data without exporting room secrets", () => {
  const saved = starter.filter((q) => q.bonus);
  const hidden = starter.filter((q) => !q.bonus);
  const profile = {
    attempts: starter.map((q, i) => attempt(q, "incorrect", i)),
    saved,
    hidden,
  };
  const withExtra = { ...profile, token: "private-key", room: "ABCDEF" };
  const json = serializeProfile(withExtra);
  assert.ok(!json.includes("private-key") && !json.includes("ABCDEF"));
  assert.deepEqual(parseProfile(json), profile);
});

void test("importing a backup preserves local corrections and deduplicates repeated entries", () => {
  const a = card("test"),
    b = card("other");
  const local = history(attempt(a, "correct"));
  const other = history(
    attempt(a, "incorrect"),
    attempt(b, "revealed", 1),
    attempt(b, "incorrect", 1),
  );
  other.saved = [a, a];
  const fresh = additions(local, other);
  assert.deepEqual(fresh.attempts, [attempt(b, "revealed", 1)]);
  assert.equal(fresh.saved.length, 1);
  assert.deepEqual(additions(other, other), history());
});

void test("only supported backups with safe sources, valid scoring and real choices are accepted", () => {
  const q = card("practice", {
    source: "https://example.com/round.pdf#page=3",
  });
  const profile = history(attempt(q, "correct"));
  function backup(extra: object) {
    return JSON.stringify({
      app: "scibo-practice",
      version: 1,
      ...profile,
      ...extra,
    });
  }
  assert.deepEqual(parseProfile(backup({})), profile);
  for (const patch of [
    { version: 2 },
    { app: "different" },
    { attempts: [{ outcome: "correct" }] },
    { saved: [{ ...q, source: "javascript:alert(1)" }] },
    { saved: [{ ...q, type: "multipleChoice" }] },
    { hidden: [{ ...q, topic: "unknown" }] },
  ])
    assert.throws(() => parseProfile(backup(patch)));
});
