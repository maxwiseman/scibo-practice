import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

// The question bank and writable room store may use different roles or projects.
export function openPracticeDb(url: string) {
  return drizzle(neon(url));
}

export async function openLocalRooms(url: string) {
  const { createClient } = await import("@libsql/client");
  return createClient({ url });
}
