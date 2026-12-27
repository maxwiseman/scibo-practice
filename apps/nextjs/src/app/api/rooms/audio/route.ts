import { audioRequest } from "~/lib/room/protocol";
import { roomAudio } from "~/server/room/service";
import { RoomError } from "~/server/room/state";
import { roomStore } from "~/server/room/store";
import { audioResponse, reader } from "~/server/speech";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return new Response(null, { status: 403 });
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 1024
  )
    return new Response(null, { status: 400 });
  const input = audioRequest.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  try {
    const audio = await roomAudio(await roomStore(), input.data, (q, speed) =>
      reader.read(q, speed),
    );
    return audioResponse(audio);
  } catch (error) {
    return new Response(null, {
      status: error instanceof RoomError ? error.status : 503,
    });
  }
}
