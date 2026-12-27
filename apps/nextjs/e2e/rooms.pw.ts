import type { Browser, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { starter } from "../src/server/starter";
import { observeReading } from "./audio";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const text = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).first();

async function setup(host: Page, individual = false) {
  await host.goto("/multiplayer");
  await host.locator("#name").fill("Maria");
  if (individual) await text(host, "Free-for-all").click();
  await button(host, "Create room").click();
  await button(host, "Settings").click();
  await host.getByRole("button", { name: /^Match / }).click();
  if (individual) await text(host, "Earn bonuses").click();
  await host.getByLabel("Toss-ups", { exact: true }).selectOption("1");
  await host.getByRole("button", { name: /^Questions / }).click();
  await text(host, "Short answer").click();
  await host.getByRole("button", { name: /^Reading / }).click();
  await text(host, "Instant").click();
  await host.getByRole("button", { name: /^Rules / }).click();
  await host.getByLabel("Buzz window").selectOption("20");
  await host.getByLabel("Answer after buzz").selectOption("30");
  await button(host, "Save settings").click();
  await expect(host.getByRole("dialog")).toHaveCount(0);
}

async function join(
  browser: Browser,
  host: Page,
  name: string,
  { watch, audio }: { watch?: boolean; audio?: boolean } = {},
) {
  const player = await browser.newPage({
    viewport: { width: 375, height: 810 },
  });
  if (audio) await observeReading(player);
  await player.goto(host.url());
  await player.locator("#name").fill(name);
  if (watch) await player.locator("#watch").click();
  await button(player, "Join room").click();
  if (!watch) await button(player, "Ready up").click();
  await expect(text(host, name)).toBeVisible();
  return player;
}

async function miss(player: Page) {
  await button(player, "Buzz in").click();
  await player.getByLabel("Your answer").fill("practice guess");
  await button(player, "Submit answer").click();
}

async function acceptBonus(host: Page, winner: Page) {
  await button(host, "Start bonus").click();
  const submit = button(winner, "Submit answer");
  await expect(submit).toBeVisible();
  if (await winner.locator("[data-choice]").count())
    await winner.locator("[data-choice]").first().click();
  else await winner.getByLabel("Your answer").fill("practice guess");
  await submit.click();
  await expect(button(host, "See results")).toBeVisible();
  if (await button(host, "Accept answer").isVisible())
    await button(host, "Accept answer").click();
  await expect(button(host, "Mark incorrect")).toBeVisible();
}

test("free-for-all restricts each buzz, awards an individual bonus and resolves a tie among leaders", async ({
  page: host,
  browser,
}) => {
  await setup(host, true);
  const second = await join(browser, host, "Evan");
  const third = await join(browser, host, "Jade");
  await button(host, "Start match").click();
  await miss(host);
  await expect(
    text(host, "You’ve buzzed. Other players can still try."),
  ).toBeVisible();
  await miss(second);
  await expect(button(host, "Buzz in")).toHaveCount(0);
  await miss(third);
  await button(host, "Accept answer").nth(2).click();
  await acceptBonus(host, third);
  await expect(button(second, "Submit answer")).toHaveCount(0);
  await button(host, "Match controls").click();
  await host.getByRole("menuitem", { name: "Adjust score" }).click();
  await host.locator("#player").selectOption({ label: "Evan" });
  await host.locator("#points").fill("14");
  await button(host, "Apply adjustment").click();
  await button(host, "See results").click();
  await expect(text(second, "Tie game")).toBeVisible();
  await button(host, "Sudden death").click();
  await expect(text(host, "Watching the tiebreak.")).toBeVisible();
  await expect(button(host, "Buzz in")).toHaveCount(0);
  await miss(second);
  await miss(third);
  await button(host, "Accept answer").nth(1).click();
  await button(host, "See results").click();
  await expect(text(third, "Winner · Jade")).toBeVisible();
  await third.reload();
  await expect(text(third, "18 pts")).toBeVisible();
  await button(host, "Rematch").click();
  await expect(button(second, "Ready up")).toBeEnabled();
  await Promise.all([second.close(), third.close()]);
});

test("a team can challenge a rebound and privately discuss the restored bonus", async ({
  page: host,
  browser,
}) => {
  await setup(host);
  const rival = await join(browser, host, "Evan");
  const teammate = await join(browser, host, "Jade");
  const watcher = await join(browser, host, "Ty", { watch: true });
  await button(host, "Room options").click();
  await host.getByRole("menuitem", { name: "Lock room", exact: true }).click();
  await expect(text(host, "Room locked")).toBeVisible();
  await button(host, "Start match").click();
  await button(host, "Pause match").click();
  await expect(text(teammate, "Match paused")).toBeVisible();
  await button(host, "Resume play").click();
  await miss(host);
  await rival.reload();
  await expect(text(rival, "Rebound · Team B")).toBeVisible();
  await expect(button(teammate, "Buzz in")).toHaveCount(0);
  await expect(button(watcher, "Buzz in")).toHaveCount(0);
  await miss(rival);
  await button(teammate, "Challenge").click();
  await expect(text(host, "Jade challenged this ruling.")).toBeVisible();
  await button(host, "Accept answer").first().click();
  await button(host, "Start bonus").click();
  await expect(text(teammate, "Team A bonus · Maria answers")).toBeVisible();
  await teammate.getByLabel("Team discussion").fill("my private suggestion");
  await button(teammate, "Send suggestion").click();
  await expect(host.getByText(/my private suggestion/)).toBeVisible();
  for (const p of [rival, watcher]) {
    await expect(p.getByText(/my private suggestion/)).toHaveCount(0);
    await expect(p.getByLabel("Team discussion")).toHaveCount(0);
  }
  await expect(button(teammate, "Submit answer")).toHaveCount(0);
  await Promise.all([rival.close(), teammate.close(), watcher.close()]);
});

test("a moderator can flag a pre-buzz answer even with microphones off", async ({
  page: reader,
  browser,
}) => {
  await reader.goto("/multiplayer");
  await reader.locator("#name").fill("Reader");
  await reader.locator("#moderate").click();
  await button(reader, "Create room").click();
  await button(reader, "Start match").waitFor();
  const first = await join(browser, reader, "Ada");
  const next = await join(browser, reader, "June");
  await button(reader, "Start match").click();
  await expect(text(reader, "Moderator only")).toBeVisible();
  await button(reader, "Blurt").click();
  await reader.getByRole("menuitem", { name: /Ada/ }).click();
  await expect(text(next, "Rebound · Team B")).toBeVisible();
  await expect(button(first, "Buzz in")).toHaveCount(0);
  await button(next, "Buzz in").click();
  await button(reader, "Correct").click();
  await expect(button(reader, "Start bonus")).toBeVisible();
  await Promise.all([first.close(), next.close()]);
});

test("an opt-in mic can only report a possible blurt to the moderator", async ({
  page: reader,
  browser,
}) => {
  await reader.goto("/multiplayer");
  await reader.locator("#name").fill("Reader");
  await reader.locator("#moderate").click();
  await reader.locator("#check-blurts").click();
  await button(reader, "Create room").click();
  await button(reader, "Start match").waitFor();
  const first = await join(browser, reader, "Ada");
  const other = await join(browser, reader, "June");
  await first.evaluate(() => {
    // An in-memory stream with two frequency bands exercises the Web
    // Audio pipeline. It never accesses hardware or plays to the speaker.
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      await ctx.resume();
      const input = ctx.createMediaStreamDestination();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(input);
      for (const hz of [390, 920]) {
        const source = ctx.createOscillator();
        source.frequency.value = hz;
        source.connect(gain);
        source.start();
      }
      window.addEventListener("test-sound", () => {
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.setValueAtTime(0, ctx.currentTime + 0.45);
      });
      window.addEventListener("test-state", () => {
        document.body.dataset.mic =
          input.stream.getAudioTracks()[0]?.readyState;
      });
      return input.stream;
    };
  });
  const alerts: unknown[] = [];
  first.on("request", (req) => {
    if (!req.url().endsWith("/api/rooms")) return;
    const { command } = req.postDataJSON() as { command?: { action: string } };
    if (command?.action === "activity") alerts.push(command);
  });
  await button(first, "Set up blurt checks").click();
  await button(first, "Test microphone").click();
  await button(first, "Enable alerts").click();
  await button(reader, "Start match").click();
  await expect(text(first, "Listening")).toBeVisible();
  await first.evaluate(() => window.dispatchEvent(new Event("test-sound")));
  await expect(text(reader, "Possible blurt · Ada")).toBeVisible();
  await expect(other.getByText(/Possible blurt/)).toHaveCount(0);
  await expect(button(first, "Buzz in")).toBeEnabled();
  expect(alerts).toEqual([{ action: "activity" }]);
  await button(reader, "Dismiss").click();
  await button(first, "Buzz in").click();
  await expect(text(first, "Wait for recognition.")).toBeVisible();
  await button(reader, "Recognize Ada").click();
  await expect(text(first, "Give your answer aloud.")).toBeVisible();
  await button(first, "Turn off blurt checks").click();
  await first.evaluate(() => window.dispatchEvent(new Event("test-state")));
  await expect(first.locator("body")).toHaveAttribute("data-mic", "ended");
  await Promise.all([first.close(), other.close()]);
});

test("after a quick rematch a returning player recovers one miss, and clearing the profile sticks", async ({
  page: host,
  browser,
}) => {
  await setup(host, true);
  const player = await join(browser, host, "Ria");
  await button(host, "Start match").click();
  await expect(button(player, "Buzz in")).toBeEnabled();
  const question = await player.locator("h1").innerText();
  await miss(player);
  await expect(button(host, "Buzz in")).toBeEnabled();
  // Leave the page before the host commits the question, keeping the seat.
  await player.goto("/progress");
  await expect(player.getByText("Your first set starts here")).toBeVisible();
  await miss(host);
  await button(host, "See results").click();
  const retry = host.getByRole("link", { name: "Retry my misses (1)" });
  const newTab = host.waitForEvent("popup");
  await retry.click();
  const practice = await newTab;
  await expect(practice.locator("h1")).toHaveText(question, {
    useInnerText: true,
  });
  await expect(button(practice, "Check answer")).toBeVisible();
  await practice.close();
  await button(host, "Rematch").click();
  await player.goto(host.url());
  await expect(button(player, "Ready up")).toBeEnabled();
  await player.getByRole("link", { name: "Progress", exact: true }).click();
  await expect(
    player.getByRole("link", { name: "Retry misses (1)" }),
  ).toBeVisible();
  await button(player, "Progress options").click();
  await player.getByRole("menuitem", { name: "Clear local progress" }).click();
  await button(player, "Clear progress").click();
  await expect(player.getByText("Your first set starts here")).toBeVisible();
  await player.goto(host.url());
  await expect(button(player, "Ready up")).toBeEnabled();
  await player.getByRole("link", { name: "Progress", exact: true }).click();
  await expect(player.getByText("Your first set starts here")).toBeVisible();
  await player.close();
});

test("moderator playback stops on a buzz, ignores stale speech events and clocks a finished bonus", async ({
  page: reader,
  browser,
}) => {
  await observeReading(reader);
  const requested: { id: string; speed: number }[] = [];
  reader.on("request", (request) => {
    if (request.url().endsWith("/api/practice/audio"))
      requested.push(request.postDataJSON() as { id: string; speed: number });
  });
  await reader.goto("/multiplayer");
  await reader.locator("#name").fill("Reader");
  await reader.locator("#moderate").click();
  await button(reader, "Create room").click();
  await button(reader, "Settings").click();
  await reader.getByRole("button", { name: /^Reading / }).click();
  await reader.getByLabel("Voice speed").selectOption("150");
  await button(reader, "Save settings").click();
  await expect(reader.getByRole("dialog")).toHaveCount(0);
  const player = await join(browser, reader, "Gina");
  await button(reader, "Start match").click();
  await button(reader, "Read aloud").click();
  const body = reader.locator("body");
  const clock = reader.getByRole("timer", { name: "Answer clock" });
  await expect(body).toHaveAttribute("data-reading", /.+/, { timeout: 25000 });
  expect(requested[0]?.id).toMatch(/-0$/);
  expect(requested[0]?.speed).toBe(150);
  await expect(button(player, "Read aloud")).toHaveCount(0);
  await expect(clock).toHaveCount(0);
  await button(player, "Buzz in").click();
  await expect(button(reader, "Correct")).toBeVisible();
  await expect(body).not.toHaveAttribute("data-reading", /.+/);
  await button(reader, "Correct").click();
  await button(reader, "Start bonus").click();
  await button(reader, "Read aloud").click();
  await expect(body).toHaveAttribute("data-reading", /.+/, { timeout: 25000 });
  expect(requested[1]?.id).toMatch(/-1$/);
  await reader.evaluate(() => window.dispatchEvent(new Event("test-stale")));
  await expect(button(reader, "Stop reading")).toBeEnabled();
  await expect(clock).toHaveCount(0);
  await button(reader, "Stop reading").click();
  await expect(clock).toHaveCount(0);
  await button(reader, "Read aloud").click();
  await expect(button(reader, "Stop reading")).toBeEnabled();
  await reader.evaluate(() => window.dispatchEvent(new Event("test-ended")));
  await expect(clock).toBeVisible();
  await expect(
    player.getByRole("timer", { name: "Answer clock" }),
  ).toBeVisible();
  await expect(button(reader, "Read aloud")).toHaveCount(0);
  await expect(button(player, "Repeat bonus")).toHaveCount(0);
  await button(reader, "Repeat bonus").click();
  await expect(clock).toHaveCount(0);
  await expect(body).toHaveAttribute("data-plays", "4");
  await expect(body).toHaveAttribute("data-position", "0");
  expect(requested.at(-1)).toEqual(requested[1]);
  await reader.evaluate(() => window.dispatchEvent(new Event("test-ended")));
  await expect(clock).toBeVisible();
  await player.close();
});

test("optional buzzer sound plays once per accepted buzz across pause and resume", async ({
  page: host,
  browser,
}) => {
  await host.addInitScript(() => {
    let cues = 0;
    window.AudioContext = class extends AudioContext {
      override createOscillator() {
        document.body.dataset.cues = String(++cues);
        return super.createOscillator();
      }
    };
  });
  await setup(host, true);
  const other = await join(browser, host, "Val");
  await button(host, "Start match").click();
  await expect(button(host, "Buzz in")).toBeEnabled();
  const toggle = async () => {
    await button(host, "Match controls").click();
    await host.getByRole("menuitemcheckbox", { name: "Buzzer sound" }).click();
  };
  const body = host.locator("body");
  await expect(body).not.toHaveAttribute("data-cues", /.+/);
  await toggle();
  await expect(body).toHaveAttribute("data-cues", "1");
  await button(other, "Buzz in").click();
  await expect(body).toHaveAttribute("data-cues", "2");
  await button(host, "Pause match").click();
  await button(host, "Resume play").click();
  await expect(text(host, "Val buzzed in")).toBeVisible();
  await expect(body).toHaveAttribute("data-cues", "2");
  await toggle();
  await other.getByLabel("Your answer").fill("unsure");
  await button(other, "Submit answer").click();
  await button(host, "Buzz in").click();
  await expect(host.getByLabel("Your answer")).toBeVisible();
  await expect(body).toHaveAttribute("data-cues", "2");
  await other.close();
});

async function audioSetup(host: Page, kind: "bonus" | "tossup") {
  await observeReading(host);
  await host.goto("/multiplayer");
  await host.locator("#name").fill("Asha");
  if (kind === "bonus") await text(host, "Free-for-all").click();
  await button(host, "Create room").click();
  await button(host, "Settings").click();
  await host.getByRole("button", { name: /^Match / }).click();
  await text(host, kind === "bonus" ? "Bonuses only" : "Toss-ups only").click();
  await host
    .getByLabel(kind === "bonus" ? "Bonuses" : "Toss-ups", { exact: true })
    .selectOption("1");
  await host.getByRole("button", { name: /^Questions / }).click();
  await text(host, "Multiple choice").click();
  await button(host, kind === "bonus" ? "Astronomy" : "Biology").click();
  await host.getByRole("button", { name: /^Reading / }).click();
  await text(host, "Audio only").click();
  await host.getByLabel("Reading speed").selectOption("300");
  await button(host, "Save settings").click();
  await expect(host.getByRole("dialog")).toHaveCount(0);
}

test("two listeners share the complete audio bonus and only the eligible player can restart it", async ({
  page: host,
  browser,
}) => {
  test.setTimeout(85000);
  await audioSetup(host, "bonus");
  const second = await join(browser, host, "Player two", { audio: true });
  const clip = (page: Page) =>
    page.waitForResponse((res) => res.url().endsWith("/api/rooms/audio"));
  const hostClip = clip(host);
  const otherClip = clip(second);
  await button(host, "Start match").click();
  const first = await hostClip;
  const secondFile = await otherClip;
  expect(first.status()).toBe(200);
  expect(secondFile.status()).toBe(200);
  const data = await first.body();
  expect(data.length).toBeGreaterThan(100000);
  expect((await secondFile.body()).equals(data)).toBe(true);
  for (const player of [host, second]) {
    await expect(text(player, "Listen to the question…")).toBeVisible({
      timeout: 20000,
    });
    await expect(player.locator("body")).not.toContainText("Milky Way");
    await expect(
      player.getByRole("timer", { name: "Answer clock" }),
    ).toHaveCount(0);
    await expect(button(player, "Repeat bonus")).toHaveCount(0);
  }
  const repeat = button(host, "Repeat bonus");
  await expect(repeat).toBeEnabled({ timeout: 25000 });
  await expect(host.locator("[data-choice]")).toHaveText(["W", "X", "Y", "Z"]);
  await expect(button(second, "Repeat bonus")).toHaveCount(0);
  await expect(second.locator("[data-choice]")).toHaveCount(0);
  await button(host, "X").click();
  const countdown = host.getByRole("timer", { name: "Answer clock" });
  await expect(countdown).toHaveText("0:18");
  let rereadDownloads = 0;
  for (const player of [host, second]) {
    player.on("request", (request) => {
      if (request.url().endsWith("/api/rooms/audio")) rereadDownloads++;
    });
  }
  await repeat.click();
  for (const player of [host, second]) {
    await expect(text(player, "Repeating the full bonus…")).toBeVisible();
    await expect(player.locator("body")).not.toContainText("Milky Way");
    await expect(button(player, "Submit answer")).toHaveCount(0);
    await expect(player.locator("body")).toHaveAttribute("data-plays", "2");
    await expect(player.locator("body")).toHaveAttribute("data-position", "0");
  }
  expect(rereadDownloads).toBe(0);
  await expect(countdown).toHaveText(/0:1[678]/, { timeout: 25000 });
  await expect(button(host, "X")).toHaveAttribute("aria-pressed", "true");
  await button(host, "Submit answer").click();
  for (const player of [host, second])
    await expect(player.locator("h1")).toContainText("Milky Way");
  await second.close();
});

test("an audio toss-up seeks after a pause, then a winning buzz silences all listeners", async ({
  page: host,
  browser,
}) => {
  test.setTimeout(55000);
  await audioSetup(host, "tossup");
  const second = await join(browser, host, "Player two", { audio: true });
  await button(host, "Start match").click();
  await expect(text(second, "Listen to the question…")).toBeVisible({
    timeout: 25000,
  });
  await expect(button(host, "Buzz in")).toBeEnabled();
  const body = host.locator("body");
  await expect(body).toHaveAttribute("data-plays", "1");
  await button(host, "Pause match").click();
  await expect(text(second, "Match paused")).toBeVisible();
  await expect(body).not.toHaveAttribute("data-reading", /.+/);
  await button(host, "Resume play").click();
  await expect(body).toHaveAttribute("data-plays", "2");
  expect(Number(await body.getAttribute("data-position"))).toBeGreaterThan(0);
  await button(second, "Buzz in").click();
  await expect(second.locator("body")).not.toHaveAttribute(
    "data-reading",
    /.+/,
  );
  await expect(body).not.toHaveAttribute("data-reading", /.+/);
  await expect(second.locator("[data-choice]")).toHaveText([
    "W",
    "X",
    "Y",
    "Z",
  ]);
  await expect(button(second, "Repeat bonus")).toHaveCount(0);
  await expect(host.locator("[data-choice]")).toHaveCount(0);
  await expect(host.locator("body")).not.toContainText("Which");
  await button(second, "W").click();
  await button(second, "Submit answer").click();
  await expect(button(host, "Buzz in")).toBeEnabled();
  await expect(body).toHaveAttribute("data-plays", "3");
  await expect(body).toHaveAttribute("data-position", "0");
  await button(host, "Buzz in").click();
  await button(host, "W").click();
  await button(host, "Submit answer").click();
  await expect(button(host, "See results")).toBeVisible();
  await second.close();
});

test("host and opponent retry the same missed toss-up in a shared review after reconnecting", async ({
  page: host,
  browser,
}) => {
  await host.setViewportSize({ width: 360, height: 760 });
  await setup(host);
  await button(host, "Settings").click();
  await host.getByRole("button", { name: /^Match / }).click();
  await host.getByLabel("Team A", { exact: true }).fill("Team\u200bA");
  await expect(button(host, "Save preset")).toBeDisabled();
  await expect(button(host, "Save settings")).toBeDisabled();
  await host.getByLabel("Team A", { exact: true }).fill("Team A");
  await host.getByRole("button", { name: /^Match / }).click();
  await button(host, "Save preset").click();
  await host.getByLabel("Preset name").fill("Fast review");
  await button(host, "Save").click();
  await host.getByRole("button", { name: /^Match / }).click();
  await host.getByLabel("Toss-ups", { exact: true }).selectOption("20");
  await button(host, "Load rules Fast review").click();
  await expect(host.getByRole("button", { name: /^Match / })).toContainText(
    "1 toss-up",
  );
  await button(host, "Save settings").click();
  const opponent = await join(browser, host, "Jo");
  await button(host, "Start match").click();
  await expect(button(host, "Buzz in")).toBeEnabled();
  const original = (await host.locator("h1").textContent()) ?? "";
  expect(original.length).toBeGreaterThan(0);
  await miss(host);
  await miss(opponent);
  await button(host, "See results").click();
  await expect(button(opponent, "Practice together (1)")).toHaveCount(0);
  await expect(host.getByText(/Average buzz/).first()).not.toBeVisible();
  await text(host, "Player stats").click();
  await expect(host.getByText(/Average buzz/).first()).toBeVisible();
  await button(host, "Room options").click();
  const download = host.waitForEvent("download");
  await host.getByRole("menuitem", { name: "Download score sheet" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
  await button(host, "Practice together (1)").click();
  await expect(text(opponent, "Shared review")).toBeVisible();
  await expect(button(host, "Start review")).toBeDisabled();
  await button(opponent, "Ready up").click();
  await button(host, "Start review").click();
  await expect(host.locator("h1")).toHaveText(original);
  await opponent.reload();
  await expect(opponent.locator("h1")).toHaveText(original);
  await expect(button(opponent, "Buzz in")).toBeEnabled();
  await miss(opponent);
  await miss(host);
  await button(host, "See results").click();
  await button(host, "Practice together (1)").click();
  await button(host, "New questions").click();
  await expect(button(host, "Start match")).toBeVisible();
  await expect(button(opponent, "Ready up")).toBeVisible();
  await opponent.close();
});

test("a late rebound keeps all four choices visible when the second player buzzes", async ({
  page: host,
  browser,
}) => {
  await host.goto("/multiplayer");
  await host.locator("#name").fill("Sara");
  await button(host, "Create room").click();
  await button(host, "Settings").click();
  await host.getByRole("button", { name: /^Questions / }).click();
  await button(host, "Biology").click();
  await text(host, "Multiple choice").click();
  await host.getByRole("button", { name: /^Reading / }).click();
  await host.getByLabel("Reading speed").selectOption("300");
  await host.getByRole("button", { name: /^Rules / }).click();
  await host.getByLabel("Buzz window").selectOption("20");
  await button(host, "Save settings").click();
  const second = await join(browser, host, "Taylor");
  await button(host, "Start match").click();
  await expect(text(host, "Buzzer open")).toBeVisible({ timeout: 23000 });
  const original = await host.locator("h1").innerText();
  const question = starter.find((q) => q.prompt === original);
  if (!question) throw new Error("Expected the complete question");
  const choices = await host.locator("[data-choice]").allTextContents();
  expect(choices).toHaveLength(4);
  await button(host, "Buzz in").click();
  await host
    .locator("[data-choice]")
    .nth(question.answer === "W" ? 1 : 0)
    .click();
  await button(host, "Submit answer").click();
  await button(second, "Buzz in").click();
  await expect(button(second, "Submit answer")).toBeVisible();
  await expect(second.locator("h1")).toHaveText(original);
  expect(await second.locator("[data-choice]").allTextContents()).toEqual(
    choices,
  );
  await second.close();
});
