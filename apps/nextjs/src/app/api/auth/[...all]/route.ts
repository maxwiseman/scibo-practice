import { env } from "~/env";

async function handler(request: Request) {
  if (
    !env.DATABASE_URL ||
    !env.AUTH_SECRET ||
    !env.AUTH_DISCORD_ID ||
    !env.AUTH_DISCORD_SECRET ||
    !env.BETTER_AUTH_URL
  ) {
    return Response.json(
      { error: "Sign-in is not configured." },
      { status: 503 },
    );
  }
  const { auth } = await import("@scibo/auth");
  return auth.handler(request);
}

export { handler as GET, handler as POST };
