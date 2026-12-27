import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

// Practice is available to guests. Validate the optional Discord integration
// in @scibo/auth only when the auth endpoint is actually enabled.
export const env = createEnv({
  server: {
    DATABASE_URL: z.string().url().optional(),
    ROOM_DATABASE_URL: z.string().url().optional(),
    AUTH_DISCORD_ID: z.string().optional(),
    AUTH_DISCORD_SECRET: z.string().optional(),
    BETTER_AUTH_URL: z.string().optional(),
    AUTH_SECRET: z.string().optional(),
    VERCEL: z.string().optional(),
  },
  experimental__runtimeEnv: {},
  emptyStringAsUndefined: true,
});
