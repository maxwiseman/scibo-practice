import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import type { Profile } from "../src/lib/progress";
import { serializeProfile } from "../src/lib/backup";
import { starter } from "../src/server/starter";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const radio = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });
const menu = (page: Page, name: string) =>
  page.getByRole("menuitem", { name, exact: true });

async function download(page: Page, name: string) {
  await button(page, "Progress options").click();
  const waiting = page.waitForEvent("download");
  await menu(page, name).click();
  const file = await waiting;
  return readFile(await file.path(), "utf8");
}
async function restore(page: Page, json: string) {
  await button(page, "Progress options").click();
  await menu(page, "Restore backup").click();
  await page.getByLabel("Scibo backup (.json)").setInputFiles({
    name: "history.json",
    mimeType: "application/json",
    buffer: Buffer.from(json),
  });
  await button(page, "Merge progress").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("a saved scrimmage survives a refresh and awards a paired bonus after self-grading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await button(page, "Practice settings").click();
  await expect(radio(page, "Scrimmage")).toHaveCount(0);
  await button(page, /^Questions /).click();
  await button(page, "Physics").click();
  await radio(page, "Scrimmage").click();
  await radio(page, "Short answer").click();
  await expect(page.getByText(/1 matching toss-up/)).toBeVisible();
  await button(page, /^Reading /).click();
  await expect(radio(page, "Scrimmage")).toHaveCount(0);
  await radio(page, "Word by word").click();
  await page.getByLabel("Reading speed").selectOption("120");
  await button(page, "Save drill").click();
  await page.getByLabel("Drill name").fill("Physics warm-up");
  await button(page, "Save").click();
  await expect(button(page, "Start drill Physics warm-up")).toBeVisible();
  await button(page, "Close").click();
  await page.reload();
  await button(page, "Practice settings").click();
  await button(page, "Start drill Physics warm-up").click();
  const prompt = page.locator("h1");
  await expect(prompt).toHaveText(/^What is/);
  await button(page, "Buzz in").click();
  const fragment = (await prompt.innerText()).split(" ").at(-1);
  await page.getByLabel("Your answer").fill("guess");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-buzz-word]")).toHaveText(fragment ?? "");
  await expect(button(page, "See results")).toBeVisible();
  await expect(page.locator("[data-buzz-review]")).toHaveCount(0);
  await button(page, "Details").click();
  await expect(page.locator("[data-buzz-review]")).toContainText("You buzzed");
  await button(page, "I got it right").click();
  await expect(button(page, "Play bonus")).toBeVisible();
  await button(page, "Question options").click();
  await menu(page, "Report question").click();
  await page.getByLabel("Issue", { exact: true }).selectOption("math");
  await page.getByLabel("Note (optional)").fill("Check the ohm symbol");
  await button(page, "Save report").click();
  await page.reload();
  await button(page, "Play bonus").click();
  await expect(page.getByText(/^Bonus·Physics$/)).toBeVisible();
  await expect(button(page, "Buzz in")).toHaveCount(0);
  await button(page, "Show answer").click();
  await button(page, "See results").click();
  await expect(page.getByText("1 / 2").first()).toBeVisible();
  await page
    .getByRole("link", { name: "Progress", exact: true })
    .first()
    .click();
  const csv = await download(page, "Export question reports");
  expect(csv).toContain("Check the ohm symbol");
  expect(csv).toContain("Broken formula");
  const backup = await download(page, "Back up all progress");
  expect(JSON.parse(backup)).toMatchObject({
    attempts: [
      {
        outcome: "correct",
        adjusted: true,
        reading: "words",
        question: { bonus: false },
      },
      { outcome: "revealed", question: { bonus: true } },
    ],
    presets: [{ name: "Physics warm-up", settings: { paired: true } }],
    reports: [{ issue: "math" }],
  });
  await button(page, "Progress options").click();
  await menu(page, "Clear local progress").click();
  await button(page, "Clear progress").click();
  await expect(page.getByText("Your first set starts here")).toBeVisible();
  await restore(page, backup);
  await page.getByLabel("Question list").selectOption("reports");
  await page.locator("summary").first().click();
  await expect(page.getByText("Check the ohm symbol")).toBeVisible();
  await page.getByRole("link", { name: "Back to practice" }).click();
  await button(page, "Practice settings").click();
  await expect(button(page, "Start drill Physics warm-up")).toBeVisible();
});

test("reading comparisons require comparable attempts and start a short audio drill", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 790 });
  const sample = starter.find(
    (q) => q.topic === "biology" && !q.bonus && q.type === "shortAnswer",
  );
  if (!sample) throw new Error("Expected a Biology toss-up");
  const now = Date.now();
  const attempts: Profile["attempts"] = Array.from({ length: 10 }, (_, i) => ({
    id: "answer-" + i,
    session: "training",
    mode: "solo",
    reading: i >= 5 ? "audio" : "instant",
    pace: "untimed",
    outcome: i < 7 ? "correct" : "incorrect",
    response: "my answer",
    at: now - 20000 + i * 1000,
    ms: 1000,
    question: { ...sample, id: "card-" + i, prompt: "Practice prompt " + i },
  }));
  await page.goto("/progress");
  await expect(page.getByRole("table")).toHaveCount(0);
  await restore(page, serializeProfile({ attempts, saved: [], hidden: [] }));
  await expect(page.getByText(/100% reading, 40% listening/)).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(2);
  const recent = page.locator("main details summary");
  await expect(recent).toHaveCount(3);
  await button(page, "Show more").click();
  await expect(recent).toHaveCount(10);
  await page.getByLabel("Group scores").selectOption("reading");
  await expect(page.getByRole("row", { name: /Audio only/ })).toContainText(
    "2 / 5",
  );
  await expect(page.getByRole("row", { name: /Instant/ })).toContainText(
    "5 / 5",
  );
  await button(page, "Filters").click();
  await page.getByLabel("Reading mode", { exact: true }).selectOption("audio");
  const drill = page.getByRole("link", { name: "Practice by ear" });
  await expect(drill).toHaveCount(0);
  await expect(recent).toHaveCount(3);
  await expect(page.getByRole("row", { name: /Instant/ })).toHaveCount(0);
  await button(page, "Clear").click();
  await drill.click();
  await expect(button(page, "Start reading")).toBeVisible();
  await expect(page.getByText(/·\s*Biology/)).toBeVisible();
  await button(page, "Practice settings").click();
  await expect(button(page, /^Reading Audio only/)).toBeVisible();
  await expect(button(page, /^Practice Adaptive · 5 questions/)).toBeVisible();
});

test("a previous version's bookmarks and history survive the storage upgrade", async ({
  page,
}) => {
  const item = starter[0];
  if (!item) throw new Error("Missing starter packet");
  // Use a document on the same origin with no React client to seed version one.
  const previous = await page.context().newPage();
  await previous.route("**/history-seed", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Previous version</title>",
    }),
  );
  await previous.goto("/history-seed");
  await previous.evaluate(
    (q) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("scibo-practice", 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          const attempts = db.createObjectStore("attempts", { keyPath: "id" });
          attempts.createIndex("at", "at");
          attempts.put({
            id: "a",
            session: "s",
            at: Date.now(),
            mode: "solo",
            question: q,
            response: "answer",
            outcome: "correct",
            ms: 1000,
          });
          db.createObjectStore("saved", { keyPath: "id" }).put(q);
          db.createObjectStore("hidden", { keyPath: "id" });
        };
        request.onsuccess = () => {
          Object.assign(window, { priorConnection: request.result });
          resolve();
        };
        request.onerror = () => reject(new Error(request.error?.message));
      }),
    item,
  );
  await page.goto("/progress");
  await expect(page.getByText(/Close older Scibo tabs/)).toBeVisible();
  await previous.close();
  await expect(
    page.getByRole("link", { name: "Practice saved (1)" }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toContainText("100%");
  await page.getByLabel("Group scores").selectOption("reading");
  await expect(page.getByText(/No reading modes recorded/)).toBeVisible();
  const saved = JSON.parse(
    await download(page, "Back up all progress"),
  ) as Profile;
  expect(saved.attempts).toHaveLength(1);
  expect(saved.saved).toContainEqual(item);
  expect(saved.presets).toEqual([]);
  expect(saved.reports).toEqual([]);
});

test("clearing in another tab discards older sessions and interrupted writes", async ({
  page,
}) => {
  await page.goto(
    "/?drill=shuffle&topic=physics&format=shortAnswer&kind=tossup",
  );
  await page.getByLabel("Your answer").fill("old draft");
  await page.keyboard.press("Enter");
  await expect(button(page, "I got it right")).toBeVisible();
  const staleRun = await page.evaluate(() =>
    sessionStorage.getItem("scibo.run.v1"),
  );
  const other = await page.context().newPage();
  await other.goto("/progress");
  await expect(other.getByRole("table")).toContainText("0 / 1");
  await button(other, "Progress options").click();
  await menu(other, "Clear local progress").click();
  await button(other, "Clear progress").click();
  await expect(button(page, "Show answer")).toBeVisible();
  await expect(button(page, "I got it right")).toHaveCount(0);
  await expect(other.getByText("Your first set starts here")).toBeVisible();
  // Recreate a previously suspended tab whose session cache predates the clear.
  const q = starter[0];
  if (!q || !staleRun) throw new Error("Missing setup");
  await page.evaluate(
    ({ q, staleRun }) => {
      sessionStorage.setItem("scibo.run.v1", staleRun);
      sessionStorage.setItem(
        "scibo.progress.pending.v1",
        JSON.stringify([
          { kind: "mark", list: "saved", question: q, remove: false },
          {
            kind: "reports",
            remove: false,
            item: {
              id: q.id,
              question: q,
              issue: "math",
              note: "deleted",
              at: Date.now(),
            },
            cleared: 0,
          },
        ]),
      );
    },
    { q, staleRun },
  );
  await page.reload();
  await expect(button(page, "Show answer")).toBeVisible();
  expect(
    await page.evaluate(() => sessionStorage.getItem("scibo.run.v1")),
  ).not.toContain("old draft");
  await page.goto("/progress");
  await expect(page.getByText("Your first set starts here")).toBeVisible();
  await expect(page.getByLabel("Question list")).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("scibo.progress.pending.v1"),
    ),
  ).toBeNull();
  await other.close();
});

test("two tabs can save named drills together and manage them from either tab", async ({
  page,
}) => {
  const other = await page.context().newPage();
  const editors = [page, other];
  await Promise.all(
    editors.map(async (p, i) => {
      await p.goto("/");
      await button(p, "Practice settings").click();
      await button(p, "Save drill").click();
      await p.getByLabel("Drill name").fill("Drill " + i);
    }),
  );
  await Promise.all(editors.map((p) => button(p, "Save").click()));
  for (const p of editors) {
    await expect(button(p, /^Start drill Drill/)).toHaveCount(2);
  }
  await button(page, "Manage Drill 0").click();
  await menu(page, "Rename").click();
  await page.getByLabel("Drill name").fill("Drill 1");
  await expect(button(page, "Save")).toBeDisabled();
  await page.getByLabel("Drill name").fill("Morning set");
  await button(page, "Save").click();
  await expect(button(other, "Start drill Morning set")).toBeVisible();
  await button(other, "Manage Morning set").click();
  await menu(other, "Delete").click();
  await expect(button(page, "Start drill Morning set")).toHaveCount(0);
  await button(other, "Undo").click();
  await expect(button(page, "Start drill Morning set")).toBeVisible();
  await other.close();
  await button(page, "Close").click();
  await button(page, "Progress").click();
  const saved = JSON.parse(
    await download(page, "Back up all progress"),
  ) as Profile;
  expect(saved.presets?.map((p) => p.name).sort()).toEqual([
    "Drill 1",
    "Morning set",
  ]);
});

test("a failed pending write leaves earlier data readable and exportable", async ({
  page,
}) => {
  const question = starter[0];
  if (!question) throw new Error("Missing starter question");
  await page.goto("/progress");
  await restore(
    page,
    serializeProfile({ attempts: [], saved: [question], hidden: [] }),
  );
  await page.evaluate((q) => {
    sessionStorage.setItem(
      "scibo.progress.pending.v1",
      JSON.stringify([
        {
          kind: "reports",
          remove: false,
          item: {
            id: q.id,
            question: q,
            issue: "math",
            note: "retry later",
            at: Date.now(),
          },
        },
      ]),
    );
    sessionStorage.setItem("simulate-quota", "yes");
  }, question);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("simulate-quota")) return;
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("Storage full", "QuotaExceededError");
    };
  });
  await page.reload();
  await expect(page.getByText(/Can’t save new progress/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Practice saved (1)" }),
  ).toBeVisible();
  expect(
    JSON.parse(await download(page, "Back up all progress")),
  ).toMatchObject({ saved: [{ id: question.id }] });
  await page.evaluate(() => sessionStorage.removeItem("simulate-quota"));
  await page.reload();
  await expect(
    page.getByLabel("Question list").locator("option[value=reports]"),
  ).toHaveText("Reports (1)");
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("scibo.progress.pending.v1"),
    ),
  ).toBeNull();
});

test("a full set keeps the score and retry action above a collapsed answer list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await expect(button(page, "Skip")).toBeVisible();
  await expect(button(page, "Save question")).toBeVisible();
  await expect(button(page, "Read aloud")).toBeVisible();
  await button(page, "Pause practice").press("Enter");
  await button(page, "Resume").click();
  await button(page, "Practice settings").click();
  await button(page, /^Practice /)
    .filter({ hasText: "Adaptive" })
    .click();
  await page.getByLabel("Questions", { exact: true }).selectOption("5");
  await expect(button(page, "Start practice")).toBeInViewport();
  await button(page, "Start practice").click();
  for (let n = 1; n <= 5; n++) {
    await expect(page.getByText(`${n} / 5`, { exact: true })).toBeVisible();
    await button(page, "Show answer").click();
    await button(page, n === 5 ? "See results" : "Next question").click();
  }
  await expect(
    page.getByRole("heading", { name: "Set complete" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Progress", exact: true }),
  ).toHaveCount(1);
  await expect(button(page, "Practice settings")).toHaveCount(1);
  await expect(button(page, "Retry misses")).toBeInViewport();
  const review = button(page, "Review answers (5)");
  await expect(review).toHaveAttribute("aria-expanded", "false");
  await review.click();
  const answers = page.locator("section details");
  await expect(answers).toHaveCount(5);
  await answers.first().locator("summary").click();
  await expect(answers.first().getByText(/Answer revealed/)).toBeVisible();
  await button(page, "Retry misses").click();
  await expect(page.getByText("1 / 5", { exact: true })).toBeVisible();
});
