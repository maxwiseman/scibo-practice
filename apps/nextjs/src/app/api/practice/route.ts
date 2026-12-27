import { z } from "zod";

import { filtersSchema } from "~/lib/filters";
import { getPackets, getPairs, getPool, isStarter } from "~/server/bank";

const input = filtersSchema.extend({
  paired: z.boolean().optional(),
  exclude: z.array(z.string().max(64)).max(300).default([]),
});

export async function POST(request: Request) {
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { error: "Choose at least one topic and a valid format." },
      { status: 400 },
    );
  }
  try {
    const { paired, exclude } = parsed.data;
    const pairs = paired
      ? await getPairs(parsed.data, 90, true, exclude)
      : undefined;
    const questions = pairs
      ? pairs.map((p) => p.tossup)
      : await getPool(parsed.data, exclude);
    const bonuses = pairs
      ? Object.fromEntries(pairs.map((p) => [p.tossup.id, p.bonus]))
      : undefined;
    return Response.json(
      { questions, bonuses, starter: isStarter },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { error: "Couldn’t reach the question bank. Try again in a moment." },
      { status: 503 },
    );
  }
}

export async function GET() {
  try {
    return Response.json(
      { packets: await getPackets() },
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch {
    return Response.json(
      { error: "Couldn’t load the source list." },
      { status: 503 },
    );
  }
}
