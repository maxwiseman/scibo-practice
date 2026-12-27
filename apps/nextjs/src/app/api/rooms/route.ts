import { packet } from "~/lib/room/protocol";
import { encodeUpdate } from "~/lib/room/updates";
import { handlePacket } from "~/server/room/service";
import { RoomError } from "~/server/room/state";
import { roomStore } from "~/server/room/store";

export const runtime = "nodejs";
export const maxDuration = 20;

function error(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const received = Date.now();
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return error("Open this room in Scibo.", 403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return error("Expected a room request.", 415);
  if (Number(request.headers.get("content-length")) > 8192)
    return error("Request too large.", 413);
  const result = packet.safeParse(await request.json().catch(() => null));
  if (!result.success)
    return error("Check the name, six-character room code and settings.", 400);
  try {
    const body = await handlePacket(
      await roomStore(),
      result.data,
      request.signal,
    );
    if (!body) return new Response(null, { status: 204 });
    return Response.json(encodeUpdate(result.data, body), {
      headers: {
        "Cache-Control": "private, no-store",
        "X-Scibo-Received": String(received),
      },
    });
  } catch (cause) {
    if (cause instanceof RoomError) return error(cause.message, cause.status);
    // Avoid logging the request body, tokens, or connection strings.
    console.error(
      "Multiplayer storage unavailable",
      cause instanceof Error ? cause.name : "Unknown",
    );
    return error(
      "The room service is unavailable. Check the database configuration or retry in a moment.",
      503,
    );
  }
}
