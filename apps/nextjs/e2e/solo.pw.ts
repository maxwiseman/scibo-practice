import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { observeReading } from "./audio";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function clickAndRefresh(page: Page, name: string) {
  const loaded = page.waitForEvent("load");
  await button(page, name).evaluate((element) => {
    (element as HTMLButtonElement).click();
    location.reload();
  });
  await loaded;
}

test("answers, bookmarks and clearing survive a reload in the click handler", async ({
  page,
}) => {
  await page.goto(
    "/?drill=shuffle&kind=tossup&topic=biology&format=multipleChoice",
  );
  await expect(page.getByText(/^Toss Up·Biology$/)).toBeVisible();
  await clickAndRefresh(page, "Save question");
  await expect(button(page, "Remove bookmark")).toBeVisible();
  await page.keyboard.press("w");
  await expect(button(page, "Check answer")).toBeEnabled();
  await clickAndRefresh(page, "Check answer");
  await expect(button(page, "Next question")).toBeVisible();
  await button(page, "Progress").click();
  await expect(
    page.getByRole("link", { name: "Practice saved (1)" }),
  ).toBeVisible();
  await button(page, "Progress options").click();
  await page.getByRole("menuitem", { name: "Clear local progress" }).click();
  await clickAndRefresh(page, "Clear progress");
  await button(page, "Progress").click();
  await expect(page.getByText("Your first set starts here")).toBeVisible();
  await expect(page.getByRole("link", { name: /Practice saved/ })).toHaveCount(
    0,
  );
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("scibo.progress.pending.v1"),
    ),
  ).toBeNull();
});

test("a specialist drill stays filtered and an accepted retry removes a miss", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 820 });
  await page.goto("/progress");
  await button(page, "Filters").click();
  await page.getByLabel("Topic", { exact: true }).selectOption("chemistry");
  await page
    .getByLabel("Answer format", { exact: true })
    .selectOption("shortAnswer");
  await page.getByLabel("Question type", { exact: true }).selectOption("bonus");
  await page.getByRole("link", { name: "Drill Chemistry" }).click();
  await expect(page.getByText(/^Bonus·Chemistry$/)).toBeVisible();
  const question = await page.locator("h1").innerText();
  await page.getByLabel("Your answer").fill("unsure");
  await page.keyboard.press("Enter");
  await expect(button(page, "I got it right")).toBeVisible();
  await button(page, "Progress").click();
  await page.getByLabel("Group scores").selectOption("format");
  await expect(page.getByRole("row", { name: /Short answer/ })).toContainText(
    "0 / 1",
  );
  await page.getByRole("link", { name: "Retry misses (1)" }).click();
  // KaTeX also includes the TeX source and MathML for screen readers.
  await expect(page.locator("h1")).toHaveText(question, { useInnerText: true });
  await button(page, "Show answer").click();
  await button(page, "I got it right").click();
  await button(page, "See results").click();
  await page
    .getByRole("link", { name: "Progress", exact: true })
    .first()
    .click();
  await expect(page.getByRole("row", { name: /Chemistry/ })).toContainText(
    "1 / 2",
  );
  await expect(page.getByRole("link", { name: /Retry misses/ })).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("the buzzer responds before releasing the pointer or focused Space key", async ({
  page,
}) => {
  await page.goto(
    "/?drill=shuffle&topic=biology&kind=tossup&format=multipleChoice",
  );
  await button(page, "Practice settings").click();
  await page.getByRole("button", { name: /^Practice / }).click();
  await page.getByRole("radio", { name: "Buzzer", exact: true }).click();
  await button(page, "Start practice").click();
  const buzz = button(page, "Buzz in");
  await buzz.hover();
  await page.mouse.down();
  await expect(page.getByLabel("Your answer")).toBeVisible();
  await page.mouse.up();
  await button(page, "Show answer").click();
  await button(page, "Next question").click();
  await buzz.focus();
  await page.keyboard.down("Space");
  await expect(page.getByLabel("Your answer")).toBeVisible();
  await page.keyboard.up("Space");
  await expect(page.getByRole("timer")).toBeVisible();
});

test("voice input requires consent and leaves an editable choice until the player submits", async ({
  page,
}) => {
  await observeReading(page);
  await page.addInitScript(() => {
    // The browser provider is simulated. Never request a real microphone.
    class Speech {
      static available() {
        return Promise.resolve("available");
      }
      processLocally = false;
      onresult?: (event: { results: { transcript: string }[][] }) => void;
      start() {
        document.body.dataset.speech = this.processLocally
          ? "device"
          : "provider";
        window.addEventListener(
          "test-result",
          () => {
            this.onresult?.({ results: [[{ transcript: "Why." }]] });
          },
          { once: true },
        );
      }
      abort() {
        delete document.body.dataset.speech;
      }
    }
    Object.assign(window, { SpeechRecognition: Speech });
  });
  await page.goto(
    "/?drill=shuffle&topic=biology&kind=tossup&format=multipleChoice",
  );
  await button(page, "Speak an answer").click();
  await expect(page.getByText(/on this device/)).toBeVisible();
  const body = page.locator("body");
  await expect(body).not.toHaveAttribute("data-speech", /.+/);
  await button(page, "Start listening").click();
  await expect(body).toHaveAttribute("data-speech", "device");
  await page.evaluate(() => window.dispatchEvent(new Event("test-result")));
  const active = page.locator("[data-choice][aria-pressed=true]");
  await expect(active).toHaveText(/^Y/);
  await expect(body).not.toHaveAttribute("data-speech", /.+/);
  await page.keyboard.press("w");
  await expect(active).toHaveText(/^W/);
  await button(page, "Read aloud").click();
  await expect(body).toHaveAttribute("data-reading", /.+/, { timeout: 25000 });
  await button(page, "Speak an answer").click();
  await expect(body).not.toHaveAttribute("data-reading", /.+/);
  await button(page, "Cancel listening").click();
  await page.evaluate(() => window.dispatchEvent(new Event("test-result")));
  await expect(active).toHaveText(/^W/);
  await expect(button(page, "Check answer")).toBeEnabled();
  await button(page, "Check answer").click();
  await expect(button(page, "Next question")).toBeVisible();
});

test("audio-only bonus hides all choices, holds the clock during a full repeat and keeps the draft", async ({
  page,
}) => {
  test.setTimeout(75000);
  await page.setViewportSize({ width: 360, height: 780 });
  await observeReading(page);
  await page.goto(
    "/?drill=shuffle&topic=astronomy&kind=bonus&format=multipleChoice",
  );
  await button(page, "Practice settings").click();
  await page.getByRole("button", { name: /^Practice / }).click();
  await page.getByRole("radio", { name: "Timed", exact: true }).click();
  await page.getByRole("button", { name: /^Reading / }).click();
  await page.getByRole("radio", { name: "Audio only", exact: true }).click();
  await page.getByLabel("Reading speed").selectOption("300");
  let downloads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/practice/audio")) downloads++;
  });
  const response = page.waitForResponse((r) =>
    r.url().endsWith("/api/practice/audio"),
  );
  await button(page, "Start practice").click();
  const wav = await response;
  expect(wav.ok()).toBe(true);
  expect(wav.headers()["content-type"]).toContain("audio/wav");
  const bytes = await wav.body();
  expect(bytes.subarray(0, 4).toString()).toBe("RIFF");
  expect(bytes.length).toBeGreaterThan(100000);
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-plays", "1", { timeout: 20000 });
  const duration = await body.getAttribute("data-reading");
  expect(Number(duration)).toBeGreaterThan(1);
  const prompt = await page.evaluate(
    () =>
      (
        JSON.parse(sessionStorage.getItem("scibo.run.v1") ?? "{}") as {
          current: { prompt: string; choices: { answer: string }[] };
        }
      ).current,
  );
  await expect(body).not.toContainText(prompt.prompt);
  await expect(page.locator("[data-choice]")).toHaveCount(0);
  await expect(button(page, "Repeat bonus")).toHaveCount(0);
  await expect(page.getByRole("timer")).toHaveCount(0);
  await expect(button(page, "Repeat bonus")).toBeVisible({ timeout: 25000 });
  await expect(page.locator("[data-choice]")).toHaveText(["W", "X", "Y", "Z"]);
  for (const choice of prompt.choices)
    await expect(body).not.toContainText(choice.answer);
  await page.keyboard.press("x");
  await expect(page.getByRole("timer")).toHaveText("0:28");
  await button(page, "Repeat bonus").click();
  await expect(page.getByRole("timer")).toHaveCount(0);
  await expect(body).toHaveAttribute("data-plays", "2");
  await expect(body).toHaveAttribute("data-position", "0");
  await expect(body).toHaveAttribute("data-reading", duration ?? "");
  expect(downloads).toBe(1);
  await expect(body).not.toContainText(prompt.prompt);
  await expect(button(page, "Repeat bonus")).toHaveCount(0);
  await expect(page.getByRole("timer")).toHaveText(/0:2[678]/, {
    timeout: 25000,
  });
  await expect(page.locator("[data-choice][aria-pressed=true]")).toHaveText(
    "X",
  );
  await button(page, "Check answer").click();
  await expect(body).toContainText(prompt.prompt);
  await expect(body).toContainText(prompt.choices[0]?.answer ?? "");
  await expect(button(page, "Repeat bonus")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("an audio toss-up stops at a buzz, survives a pause and never offers a replay", async ({
  page,
}) => {
  await observeReading(page);
  await page.goto(
    "/?drill=shuffle&topic=biology&kind=tossup&format=multipleChoice",
  );
  await button(page, "Practice settings").click();
  await page.getByRole("button", { name: /^Practice / }).click();
  await page.getByRole("radio", { name: "Buzzer", exact: true }).click();
  await page.getByRole("button", { name: /^Reading / }).click();
  await page.getByRole("radio", { name: "Audio only", exact: true }).click();
  await button(page, "Start practice").click();
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-plays", "1", { timeout: 25000 });
  await expect(button(page, "Buzz in")).toBeEnabled();
  // Some audio devices begin rendering later than the scheduled start.
  await expect(body).toHaveAttribute("data-audible", "yes");
  await button(page, "Pause practice").click();
  await expect(body).not.toHaveAttribute("data-reading", /.+/);
  await button(page, "Resume").click();
  await expect(body).toHaveAttribute("data-plays", "2");
  expect(Number(await body.getAttribute("data-position"))).toBeGreaterThan(0);
  await button(page, "Buzz in").click();
  await expect(body).not.toHaveAttribute("data-reading", /.+/);
  await expect(page.locator("[data-choice]")).toHaveText(["W", "X", "Y", "Z"]);
  await expect(button(page, "Repeat bonus")).toHaveCount(0);
  await expect(button(page, "Read aloud")).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("test-stale")));
  await expect(page.getByRole("timer")).toBeVisible();
  await page.reload();
  await expect(page.locator("[data-choice]")).toHaveText(["W", "X", "Y", "Z"]);
  await expect(button(page, "Start reading")).toHaveCount(0);
});

test("failed audio keeps the question hidden and a fresh tap can retry", async ({
  page,
}) => {
  await page.goto(
    "/?drill=shuffle&topic=biology&kind=bonus&format=shortAnswer",
  );
  await button(page, "Practice settings").click();
  await page.getByRole("button", { name: /^Reading / }).click();
  await page.getByRole("radio", { name: "Audio only", exact: true }).click();
  await page.route(
    "**/api/practice/audio",
    (route) => route.fulfill({ status: 503 }),
    { times: 1 },
  );
  await button(page, "Start practice").click();
  await expect(button(page, "Retry audio")).toBeEnabled();
  await expect(page.locator("h1")).toHaveText("Couldn’t play the question.");
  await expect(page.getByLabel("Your answer")).toHaveCount(0);
  await button(page, "Retry audio").click();
  await expect(page.locator("h1")).toHaveText("Listen to the question…", {
    timeout: 25000,
  });
  await expect(page.getByRole("timer")).toHaveCount(0);
  await button(page, "Show answer").click();
  await expect(page.locator("h1")).not.toHaveText("Listen to the question…");
});

test("instant and word-by-word controls are independent of pace and persist", async ({
  page,
}) => {
  await page.goto(
    "/?drill=shuffle&topic=biology&kind=tossup&format=multipleChoice",
  );
  await button(page, "Practice settings").click();
  await page.getByRole("button", { name: /^Reading / }).click();
  await page.getByRole("radio", { name: "Word by word", exact: true }).click();
  await page.getByLabel("Reading speed").selectOption("120");
  await button(page, "Start practice").click();
  await expect(page.locator("[data-choice]")).toHaveCount(0);
  await expect(page.locator("h1")).toHaveText(/^Which( \S+)?$/);
  await expect(page.locator("h1")).toHaveText(/^Which \S+ \S+/);
  await button(page, "Practice settings").click();
  await page.getByRole("button", { name: /^Practice / }).click();
  await page.getByRole("radio", { name: "Buzzer", exact: true }).click();
  await page.getByRole("button", { name: /^Reading / }).click();
  await page.getByRole("radio", { name: "Instant", exact: true }).click();
  await button(page, "Start practice").click();
  await expect(button(page, "Buzz in")).toBeVisible();
  await expect(page.locator("[data-choice]")).toHaveCount(4);
  await page.reload();
  await expect(page.locator("[data-choice]")).toHaveCount(4);
  await expect(button(page, "Buzz in")).toBeVisible();
});

test("the next audio question is prepared on review and stays silent until requested", async ({
  page,
}) => {
  test.setTimeout(65000);
  await observeReading(page);
  await page.goto(
    "/?drill=shuffle&topic=physics&kind=tossup&format=multipleChoice",
  );
  await button(page, "Practice settings").click();
  await page.getByRole("button", { name: /^Reading / }).click();
  await page.getByRole("radio", { name: "Audio only", exact: true }).click();
  await page.getByLabel("Reading speed").selectOption("210");
  const requests: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/api/practice/audio"))
      requests.push((req.postDataJSON() as { id: string }).id);
  });
  await button(page, "Start practice").click();
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-plays", "1", { timeout: 25000 });
  const upcoming = page.waitForResponse((response) =>
    response.url().endsWith("/api/practice/audio"),
  );
  await button(page, "Show answer").click();
  expect((await upcoming).status()).toBe(200);
  await expect(body).not.toHaveAttribute("data-reading", /.+/);
  await expect(body).toHaveAttribute("data-plays", "1");
  await button(page, "Next question").click();
  await expect(body).toHaveAttribute("data-plays", "2");
  await expect(page.locator("h1")).toHaveText("Listen to the question…");
  expect(requests.length).toBe(2);
  expect(requests[0]).not.toBe(requests[1]);
  const next = await page.evaluate(
    () =>
      (
        JSON.parse(sessionStorage.getItem("scibo.run.v1") ?? "{}") as {
          current: { id: string };
        }
      ).current.id,
  );
  expect(next).toBe(requests[1]);
});

test("on-device English setup needs a click, never starts the microphone or falls back silently", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let attempts = 0;
    class Recognition {
      static available() {
        return Promise.resolve("downloadable");
      }
      static install() {
        document.body.dataset.installs = String(++attempts);
        return Promise.resolve(attempts > 1);
      }
      processLocally = false;
      maxAlternatives = 1;
      phrases: { phrase: string }[] = [];
      onresult?: (event: { results: { transcript: string }[][] }) => void;
      start() {
        document.body.dataset.provider = this.processLocally
          ? "device"
          : "external";
        document.body.dataset.alternatives = String(this.maxAlternatives);
        document.body.dataset.letters = this.phrases
          .map((item) => item.phrase)
          .join("");
        this.onresult?.({
          results: [[{ transcript: "eggs" }, { transcript: "ex" }]],
        });
      }
      abort() {
        /* Test double has no stream. */
      }
    }
    class Phrase {
      constructor(public phrase: string) {}
    }
    Object.assign(window, {
      SpeechRecognition: Recognition,
      SpeechRecognitionPhrase: Phrase,
    });
  });
  await page.goto(
    "/?drill=shuffle&topic=physics&kind=tossup&format=multipleChoice",
  );
  const body = page.locator("body");
  await button(page, "Speak an answer").click();
  const setup = button(page, "Set up on-device English");
  await expect(setup).toBeEnabled();
  await expect(body).not.toHaveAttribute("data-installs", /.+/);
  await setup.click();
  await expect(
    page.getByText(/language pack couldn’t be installed/),
  ).toBeVisible();
  await expect(body).not.toHaveAttribute("data-provider", /.+/);
  await setup.click();
  await expect(button(page, "Start listening")).toBeEnabled();
  await expect(body).not.toHaveAttribute("data-provider", /.+/);
  await button(page, "Start listening").click();
  await expect(body).toHaveAttribute("data-provider", "device");
  await expect(body).toHaveAttribute("data-alternatives", "3");
  await expect(body).toHaveAttribute("data-letters", "WXYZ");
  await expect(page.locator("[data-choice][aria-pressed=true]")).toHaveText(
    /^X/,
  );
  await expect(button(page, "Check answer")).toBeEnabled();
});

test("the production reader handles math, validates the prompt ID and serves only audio", async ({
  request,
}) => {
  const endpoint = "/api/practice/audio";
  const math = { id: "starter-13-0", speed: 180 };
  const custom = await request.post(endpoint, {
    data: { ...math, prompt: "Arbitrary text" },
  });
  expect(custom.status()).toBe(400);
  const missing = await request.post(endpoint, {
    data: { ...math, id: "missing" },
  });
  expect(missing.status()).toBe(404);
  const [a, b] = await Promise.all([
    request.post(endpoint, { data: math }),
    request.post(endpoint, { data: math }),
  ]);
  expect(a.status()).toBe(200);
  expect(b.status()).toBe(200);
  expect(a.headers()["content-type"]).toBe("audio/wav");
  expect(a.headers()["cache-control"]).toContain("no-store");
  const bytes = await a.body();
  expect(bytes.equals(await b.body())).toBe(true);
  expect(bytes.readUInt32LE(24)).toBe(24000);
  expect(bytes.readUInt32LE(40)).toBe(bytes.length - 44);
  expect(bytes.length).toBeGreaterThan(240000);
});

test("audio review replays only what was audible at the buzz and stops when collapsed", async ({
  page,
}) => {
  const requests: string[] = [];
  await observeReading(page);
  page.on("request", (r) => {
    if (r.url().endsWith("/api/practice/audio"))
      requests.push((r.postDataJSON() as { id: string }).id);
  });
  await page.goto(
    "/?drill=shuffle&topic=biology&kind=tossup&format=multipleChoice",
  );
  await button(page, "Practice settings").click();
  await page.getByRole("button", { name: /^Practice / }).click();
  await page.getByRole("radio", { name: "Buzzer", exact: true }).click();
  await page.getByRole("button", { name: /^Reading / }).click();
  await page.getByRole("radio", { name: "Audio only", exact: true }).click();
  await button(page, "Start practice").click();
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-audible", "yes", { timeout: 25000 });
  await button(page, "Pause practice").click();
  await expect(body).not.toHaveAttribute("data-reading", /.+/);
  await button(page, "Resume").click();
  await expect(body).toHaveAttribute("data-plays", "2");
  await expect(body).toHaveAttribute("data-audible", "yes");
  await button(page, "Buzz in").click();
  await expect(button(page, "Read aloud")).toHaveCount(0);
  await expect(button(page, "Hear up to buzz")).toHaveCount(0);
  await page.locator("[data-choice]").first().click();
  await button(page, "Check answer").click();
  await expect(button(page, "Next question")).toBeVisible();
  await button(page, "Save question").click();
  await button(page, "Details").click();
  const audio = button(page, "Hear up to buzz");
  await audio.click();
  await expect(body).toHaveAttribute("data-plays", "3");
  const prefix = Number(await body.getAttribute("data-duration"));
  const offset = await page.evaluate(
    () =>
      (
        JSON.parse(sessionStorage.getItem("scibo.run.v1") ?? "{}") as {
          buzzOffset: number;
        }
      ).buzzOffset,
  );
  expect(prefix * 1000).toBeCloseTo(offset, 0);
  expect(prefix).toBeGreaterThan(0.15);
  await expect(audio).toBeVisible();
  await audio.click();
  await expect(body).toHaveAttribute("data-plays", "4");
  await button(page, "Details").click();
  await expect(body).not.toHaveAttribute("data-reading", /.+/);
  expect(requests).toHaveLength(2);
  expect(new Set(requests).size).toEqual(2);
});

test("fast decoding waits for a slow audio device without a second tap", async ({
  page,
  request,
}) => {
  await observeReading(page);
  // The native output can take longer than a cached question to come online.
  await page.addInitScript(() => {
    window.AudioContext = class extends AudioContext {
      constructor(...args: ConstructorParameters<typeof AudioContext>) {
        super(...args);
        Object.defineProperty(this, "state", {
          value: "suspended",
          configurable: true,
        });
      }
      override async resume() {
        const data = document.body.dataset;
        data.resumes = String(Number(data.resumes ?? 0) + 1);
        await Promise.all([
          super.resume(),
          new Promise<void>((resolve) => setTimeout(resolve, 2000)),
        ]);
        Reflect.deleteProperty(this, "state");
      }
    };
  });
  await page.goto(
    "/?drill=shuffle&topic=physics&format=shortAnswer&kind=tossup&reading=audio",
  );
  await expect(button(page, "Start reading")).toBeVisible();
  const id = await page.evaluate(
    () =>
      (
        JSON.parse(sessionStorage.getItem("scibo.run.v1") ?? "{}") as {
          current: { id: string };
        }
      ).current.id,
  );
  const warm = await request.post("/api/practice/audio", {
    data: { id, speed: 180 },
  });
  expect(warm.status()).toBe(200);
  await button(page, "Start reading").click();
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-audible", "yes");
  await expect(body).toHaveAttribute("data-resumes", "1");
  await expect(button(page, "Retry audio")).toHaveCount(0);
  await expect(page.locator("h1")).toHaveText("Listen to the question…");
});

test("short answers keep dictation in the field and Skip beside Check answer", async ({
  page,
}) => {
  // Keep the consent check independent of installed recognition services.
  await page.addInitScript(() => {
    Object.assign(window, {
      SpeechRecognition: class {
        static available() {
          return Promise.resolve("available");
        }
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(
    "/?drill=shuffle&topic=earth%20science&kind=bonus&format=shortAnswer",
  );
  const field = page.getByLabel("Your answer", { exact: true });
  const mic = button(page, "Speak an answer");
  await expect(mic).toBeVisible();
  const rect = await page.locator('[data-slot="input-group"]').boundingBox();
  const icon = await mic.boundingBox();
  if (!rect || !icon) throw Error("Missing answer controls");
  expect(icon.x).toBeGreaterThan(rect.x);
  expect(icon.x + icon.width).toBeLessThanOrEqual(rect.x + rect.width);
  expect(icon.y).toBeGreaterThanOrEqual(rect.y);
  expect(icon.y + icon.height).toBeLessThanOrEqual(rect.y + rect.height);
  await field.fill("calcite");
  await mic.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("calcite");
  await expect(button(page, "Question options")).toHaveCount(0);
  const skip = button(page, "Skip");
  const check = button(page, "Check answer");
  await expect(check).toBeEnabled();
  const left = await skip.boundingBox();
  const right = await check.boundingBox();
  if (!left || !right) throw Error("Missing buttons");
  expect(left.x).toBeLessThan(right.x);
  expect(
    Math.abs(left.y + left.height / 2 - right.y - right.height / 2),
  ).toBeLessThan(2);
  await skip.click();
  await expect(page.getByText("Skipped", { exact: true })).toBeVisible();
});

test("accuracy opens progress without losing a draft", async ({ page }) => {
  await page.goto("/?drill=shuffle&format=shortAnswer");
  const field = page.getByLabel("Your answer", { exact: true });
  const gauge = button(page, "Progress");
  await field.fill("draft");
  await expect(gauge).toContainText("—");
  await gauge.click();
  await expect(
    page.getByRole("dialog", { name: "Practice progress" }),
  ).toBeVisible();
  await button(page, "Back to practice").click();
  await expect(field).toHaveValue("draft");
  await button(page, "Check answer").click();
  await expect(gauge).toContainText("0%");
  await button(page, "I got it right").click();
  await expect(gauge).toContainText("100%");
  await gauge.click();
  await expect(page.getByText(/This set · 1 of 1 correct/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "Next question")).toBeVisible();
});
