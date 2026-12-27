import { z } from "zod";

import { getQuestion } from "~/server/bank";
import { audioResponse, reader } from "~/server/speech";

export const runtime = "nodejs";
export const maxDuration = 60;

// Only read existing questions. Do not accept text, answer keys or URLs.
const input = z
  .object({
    id: z.string().min(1).max(64),
    speed: z.int().min(90).max(400),
  })
  .strict();

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return new Response(null, { status: 403 });
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 1024
  )
    return new Response(null, { status: 400 });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  try {
    const question =
      parsed.data.id === "sample"
        ? {
            topic: "physics" as const,
            type: "shortAnswer" as const,
            bonus: false,
            choices: [],
            prompt:
              "A wave has a frequency of fifty hertz. What is its period in seconds?",
          }
        : await getQuestion(parsed.data.id);
    if (!question) return new Response(null, { status: 404 });
    return audioResponse(await reader.read(question, parsed.data.speed));
  } catch {
    return new Response(null, { status: 503 });
  }
}
