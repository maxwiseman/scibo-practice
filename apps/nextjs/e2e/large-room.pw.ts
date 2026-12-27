import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import type { Packet } from "../src/lib/room/protocol";
import type { ResponseData } from "../src/lib/room/updates";
import { ROOM_SIZE } from "../src/lib/room/types";

test("a full free-for-all keeps Start visible and awards only one simultaneous buzz", async ({
  page,
  request,
}) => {
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/multiplayer");
  await page.getByLabel("Your name").fill("Host");
  await page.getByText("Free-for-all", { exact: true }).click();
  await button("Create room").click();
  await button("Settings").click();
  await button(/^Match /).click();
  await page.getByLabel("Toss-ups", { exact: true }).selectOption("1");
  await button(/^Questions /).click();
  await button("Physics").click();
  await page.getByRole("radio", { name: "Short answer", exact: true }).click();
  await button(/^Reading /).click();
  await page.getByRole("radio", { name: "Instant", exact: true }).click();
  await button(/^Rules /).click();
  await page.getByLabel("Buzz window").selectOption("20");
  await button("Save settings").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const code = new URL(page.url()).searchParams.get("room");
  if (!code) throw new Error("Missing room code");

  // One browser and the other seats using the same public room protocol.
  async function post(data: Packet) {
    const response = await request.post("/api/rooms", { data });
    const packet = (await response.json()) as ResponseData;
    return { ...packet, status: response.status() };
  }
  const players = await Promise.all(
    Array.from({ length: ROOM_SIZE - 1 }, async (_, index) => {
      const joined = await post({
        type: "join",
        name: "Guest " + (index + 1),
        code,
        watch: false,
      });
      if (!joined.token || !joined.view)
        throw new Error(joined.error ?? "Missing guest seat");
      const { token, view } = joined;
      const ready = await post({
        type: "act",
        code,
        token,
        requestId: randomUUID(),
        turn: view.turn,
        command: { action: "ready", value: true },
      });
      expect(ready.status).toBe(200);
      return token;
    }),
  );
  const start = button("Start match");
  await expect(
    page.getByText(`${ROOM_SIZE} of ${ROOM_SIZE} ready`),
  ).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(start).toBeInViewport();
  await start.click();
  await expect(page.getByText(`All ${ROOM_SIZE} tied`)).toBeVisible();
  await expect(page.getByText("Buzzer open", { exact: true })).toBeVisible();
  const first = players[0];
  if (!first) throw new Error("Missing player");
  const { view } = await post({
    type: "sync",
    code,
    token: first,
    since: -1,
    shown: 0,
  });
  if (!view) throw new Error("Missing active match");
  const buzzes = await Promise.all(
    players.map((token) =>
      post({
        type: "act",
        code,
        token,
        turn: view.turn,
        requestId: randomUUID(),
        command: { action: "buzz" },
      }),
    ),
  );
  expect(buzzes.filter((b) => b.status === 200)).toHaveLength(1);
  expect(buzzes.filter((b) => b.status === 409)).toHaveLength(ROOM_SIZE - 2);
  const index = buzzes.findIndex((b) => b.status === 200);
  const winner = players[index];
  const buzz = buzzes[index]?.view;
  if (!winner || !buzz) throw new Error("Missing winning buzz");
  expect(
    (
      await post({
        type: "act",
        code,
        token: winner,
        turn: buzz.turn,
        requestId: randomUUID(),
        command: { action: "submit", response: "ohm" },
      })
    ).status,
  ).toBe(200);
  await button("See results").click();
  await expect(
    page.getByRole("heading", { name: `Winner · Guest ${index + 1}` }),
  ).toBeVisible();
  await expect(
    page.locator("summary").getByText("4 pts", { exact: true }),
  ).toBeVisible();
  const standings = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Standings" }) })
    .last();
  // The top three plus the host, who sorts behind the tied guests.
  await expect(standings.getByText("You", { exact: true })).toBeVisible();
  await expect(standings.locator("summary")).toHaveCount(4);
  await button(`Show all ${ROOM_SIZE} players`).click();
  await expect(standings.locator("summary")).toHaveCount(ROOM_SIZE);
  await button("Show fewer").click();
  await page.reload();
  await expect(
    page.locator("summary").getByText("4 pts", { exact: true }),
  ).toBeVisible();
  await expect(standings.locator("summary")).toHaveCount(4);
});
