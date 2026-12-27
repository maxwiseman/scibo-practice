import { z } from "zod";

import { filtersSchema } from "../filters";
import { validRoomName } from "./types";

const name = z.string().trim().refine(validRoomName);
const team = z.enum(["A", "B"]);
const seat = z.enum(["A", "B", "play", "watch"]);
const id = z.string().uuid();
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z2-9]{6}$/);

export const rules = filtersSchema.extend({
  competition: z.enum(["teams", "individual"]).optional(),
  names: z
    .object({ A: name, B: name })
    .refine((t) => t.A.toLowerCase() !== t.B.toLowerCase()),
  moderated: z.boolean(),
  blurtChecks: z.boolean().optional(),
  count: z.int().min(1).max(30),
  reading: z.enum(["instant", "words", "audio"]).optional(),
  speed: z.union([z.literal(0), z.int().min(90).max(400)]),
  buzzSeconds: z.int().min(3).max(30),
  answerSeconds: z.int().min(2).max(60),
  bonusSeconds: z.int().min(5).max(90),
  halfMinutes: z.int().min(0).max(20),
  interrupts: z.boolean(),
});

export const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("ready"), value: z.boolean() }),
  z.object({ action: z.literal("seat"), id, seat }),
  z.object({ action: z.literal("captain"), id }),
  z.object({ action: z.literal("host"), id }),
  z.object({ action: z.literal("remove"), id }),
  z.object({ action: z.literal("lock"), value: z.boolean() }),
  z.object({ action: z.literal("settings"), rules }),
  z.object({ action: z.literal("balance") }),
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("buzz") }),
  z.object({ action: z.literal("activity") }),
  z.object({ action: z.literal("dismissAlert"), id }),
  z.object({ action: z.literal("callBlurt"), id }),
  z.object({ action: z.literal("manualBlurt"), id }),
  z.object({ action: z.literal("recognize") }),
  z.object({ action: z.literal("read") }),
  z.object({ action: z.literal("repeat") }),
  z.object({
    action: z.literal("submit"),
    response: z.string().trim().min(1).max(400),
  }),
  z.object({
    action: z.literal("rule"),
    verdict: z.enum(["correct", "incorrect", "blurt"]),
  }),
  z.object({
    action: z.literal("message"),
    text: z.string().trim().min(1).max(180),
  }),
  z.object({ action: z.literal("challenge") }),
  z.object({
    action: z.literal("explain"),
    note: z.string().trim().min(1).max(240),
  }),
  z.object({ action: z.literal("bonusBegan") }),
  z.object({ action: z.literal("dismiss") }),
  z.object({ action: z.literal("correct"), ruling: z.int().min(0).max(100) }),
  z.object({
    action: z.literal("adjust"),
    team,
    delta: z.int().min(-100).max(100),
    label: z.string().trim().max(80),
  }),
  z.object({
    action: z.literal("adjustPlayer"),
    id,
    delta: z.int().min(-100).max(100),
    label: z.string().trim().max(80),
  }),
  z.object({ action: z.literal("undoAdjustment") }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("void") }),
  z.object({ action: z.literal("next") }),
  z.object({ action: z.literal("finish") }),
  z.object({ action: z.literal("lobby") }),
  z.object({ action: z.literal("practiceTogether") }),
  z.object({ action: z.literal("cancelReview") }),
  z.object({ action: z.literal("tieBreak") }),
  z.object({ action: z.literal("leave") }),
  z.object({ action: z.literal("claim") }),
]);

export type Command = z.infer<typeof command>;
const member = z.object({
  code,
  token: z.string().min(32).max(128),
  known: z
    .object({ match: z.string().max(64), count: z.int().min(0).max(128) })
    .optional(),
});

export const audioRequest = member.extend({ turn: z.int().nonnegative() });
export type AudioRequest = z.infer<typeof audioRequest>;

export const packet = z.discriminatedUnion("type", [
  z.object({ type: z.literal("create"), name, rules }),
  z.object({
    type: z.literal("join"),
    code,
    name,
    watch: z.boolean(),
    joinToken: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  }),
  member.extend({
    type: z.literal("sync"),
    since: z.int().min(-1),
    shown: z.int().min(0).max(100000),
  }),
  member.extend({
    type: z.literal("act"),
    requestId: id,
    turn: z.int().nonnegative(),
    command,
  }),
]);
export type Packet = z.infer<typeof packet>;
