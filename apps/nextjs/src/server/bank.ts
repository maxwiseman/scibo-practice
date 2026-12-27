import { z } from "zod";

import { sql } from "@scibo/db";
import { openPracticeDb } from "@scibo/db/practice";

import type { Filters, Pair, Question } from "../lib/questions";
import { env } from "../env";
import {
  allTopics,
  isRound,
  matches,
  packetOrder,
  promptKey,
} from "../lib/questions";

const nonempty = z.string().trim().min(1);
const row = z.object({
  id: nonempty,
  valid: z.literal(true),
  topic: z.enum(allTopics),
  type: z.enum(["shortAnswer", "multipleChoice"]),
  bonus: z.boolean(),
  number: z.number().int(),
  // The original import calls this column "question". Newer databases use "prompt".
  question: z.string().nullish(),
  prompt: z.string().nullish(),
  html_url: z.string().nullish(),
  pronunciations: z.array(z.string()).catch([]),
  explanation: z.string().nullish(),
  answer: z.union([
    nonempty,
    z
      .array(
        z.object({
          letter: nonempty.toUpperCase().regex(/^[WXYZ]$/),
          answer: nonempty,
          correct: z.boolean(),
        }),
      )
      .length(4),
  ]),
});

export function parseQuestion(raw: unknown): Question | undefined {
  const result = row.safeParse(raw);
  if (!result.success) return;
  const data = result.data;
  const prompt = data.prompt?.trim()
    ? data.prompt.trim()
    : data.question?.trim();
  if (!prompt) return;
  const { id, bonus, topic, type, number, answer, pronunciations } = data;
  const item = {
    id,
    bonus,
    topic,
    type,
    number,
    prompt,
    pronunciations,
    source: /^https?:\/\//i.test(data.html_url ?? "")
      ? (data.html_url ?? "")
      : "",
    explanation: data.explanation?.trim() ?? "",
  };
  if (type === "shortAnswer") {
    if (typeof answer !== "string") return;
    return { ...item, answer, choices: [] };
  }
  if (typeof answer === "string") return;
  const correct = answer.filter((choice) => choice.correct);
  if (correct.length !== 1 || !correct[0]) return;
  const choices = answer
    .map(({ letter, answer }) => ({ letter, answer }))
    .sort((a, b) => a.letter.localeCompare(b.letter));
  if (new Set(choices.map((c) => c.letter)).size !== choices.length) return;
  return { ...item, answer: correct[0].letter, choices };
}

// Rank just the IDs first. Read the larger JSON fields only for the sample.
// Pairing ignores page fragments: a packet can span many PDF pages.
export function sampleQuery(
  filters: Filters,
  limit: number,
  paired: boolean,
  exclude: string[],
) {
  const where = [
    sql`valid = true`,
    sql`topic::text in (${sql.join(
      filters.topics.map((t) => sql`${t}`),
      sql`, `,
    )})`,
  ];
  if (filters.format !== "both")
    where.push(sql`type::text = ${filters.format}`);
  if (filters.kind !== "both")
    where.push(sql`bonus = ${filters.kind === "bonus"}`);
  if (filters.packet) {
    where.push(
      isRound(filters.packet)
        ? sql`split_part(html_url, '#', 1) = ${filters.packet}`
        : sql`starts_with(html_url, ${filters.packet})`,
    );
  }
  if (exclude.length)
    where.push(
      sql`id::text not in (${sql.join(
        exclude.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
  const join = paired
    ? sql`
    join question b on b.bonus and b.valid and b.number = q.number and b.topic = q.topic
      and split_part(b.html_url, '#', 1) = split_part(q.html_url, '#', 1)
      and b.html_url <> ''
      -- Duplicate imports are common. Do not guess between different keys
      -- at the same place in a packet.
      and not exists (
        select 1 from question d
        where d.valid and d.topic = q.topic and d.number = q.number
          and split_part(d.html_url, '#', 1) = split_part(q.html_url, '#', 1)
          and d.id not in (q.id, b.id)
          and (coalesce(to_jsonb(d)->>'prompt', to_jsonb(d)->>'question'), d.answer::jsonb)
          is distinct from (
            case when d.bonus
              then coalesce(to_jsonb(b)->>'prompt', to_jsonb(b)->>'question')
              else coalesce(to_jsonb(q)->>'prompt', to_jsonb(q)->>'question') end,
            case when d.bonus then b.answer::jsonb else q.answer::jsonb end)
      )`
    : sql.empty();
  return sql`
    with sample as (
      select id, row_number() over (partition by topic order by random()) as rank
      from question where ${sql.join(where, sql` and `)}
      order by rank, random() limit ${limit}
    )
    select to_jsonb(q) as item, ${paired ? sql`to_jsonb(b)` : sql`null`} as partner
    from sample s join question q on q.id = s.id ${join}
    order by s.rank, random()`;
}

const db = env.DATABASE_URL ? openPracticeDb(env.DATABASE_URL) : null;
export const isStarter = !db;

export async function getQuestion(id: string) {
  // A saved starter question can outlive the switch to the imported bank.
  if (!db || id.startsWith("starter-")) {
    const { starter } = await import("./starter");
    return starter.find((q) => q.id === id);
  }
  if (!z.string().uuid().safeParse(id).success) return;
  const { rows } = await db.execute<{ item: unknown }>(
    sql`select to_jsonb(q) as item from question q where q.id = ${id} and q.valid limit 1`,
  );
  return parseQuestion(rows[0]?.item);
}

export async function getPackets() {
  if (!db) return ["starter/1", "starter/2"];
  const { rows } = await db.execute<{ packet: string }>(sql`
    select distinct split_part(html_url, '#', 1) as packet
    from question where valid and html_url ~ '^https?://[^?#]+[.]pdf'
  `);
  return rows.map((row) => row.packet);
}

async function sample(
  filters: Filters,
  limit: number,
  paired: boolean,
  exclude: string[],
) {
  if (!db) {
    const { starter } = await import("./starter");
    return starter
      .filter((item) => matches(item, filters) && !exclude.includes(item.id))
      .map((item) => ({
        item,
        partner: paired
          ? starter.find((q) => q.number === item.number && q.bonus)
          : undefined,
      }));
  }
  const result = await db.execute<{ item: unknown; partner: unknown }>(
    sampleQuery(filters, limit, paired, exclude),
  );
  return result.rows.map(({ item, partner }) => ({
    item: parseQuestion(item),
    partner: paired ? parseQuestion(partner) : undefined,
  }));
}

export function shuffle<T>(values: T[]) {
  for (let n = values.length - 1; n > 0; n--) {
    const i = Math.floor(Math.random() * (n + 1));
    const current = values[n];
    const swap = values[i];
    if (current !== undefined && swap !== undefined) {
      values[n] = swap;
      values[i] = current;
    }
  }
  return values;
}

export async function getPool(filters: Filters, exclude: string[]) {
  const rows = await sample(filters, 90, false, exclude);
  const unique = new Map<string, Question>();
  for (const { item } of rows) {
    if (item) unique.set(promptKey(item), item);
  }
  const items = [...unique.values()];
  return isRound(filters.packet) ? items.sort(packetOrder) : shuffle(items);
}

export async function getPairs(
  filters: Filters,
  count: number,
  paired: boolean,
  exclude: string[] = [],
): Promise<Pair[]> {
  const result: Pair[] = [];
  const seen = new Set<string>();
  const ordered = isRound(filters.packet);
  const rows = await sample(
    { ...filters, kind: "tossup" },
    ordered ? 90 : Math.max(count * 3, 24),
    paired,
    exclude,
  );
  if (ordered)
    rows.sort((a, b) => (a.item?.number ?? 0) - (b.item?.number ?? 0));
  else shuffle(rows);
  for (const { item, partner } of rows) {
    if (!item || (paired && !partner)) continue;
    if (seen.has(promptKey(item)) || (partner && seen.has(promptKey(partner))))
      continue;
    seen.add(promptKey(item));
    if (partner) seen.add(promptKey(partner));
    result.push({ tossup: item, bonus: partner });
    if (result.length === count) break;
  }
  // Re-use older questions only after exhausting unseen pairs on rematches.
  if (result.length < count && exclude.length) {
    const fallback = await getPairs(filters, count, paired);
    result.push(
      ...fallback.filter(
        (p) =>
          !seen.has(promptKey(p.tossup)) &&
          (!p.bonus || !seen.has(promptKey(p.bonus))),
      ),
    );
  }
  return result.slice(0, count);
}
