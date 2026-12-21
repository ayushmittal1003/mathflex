import { bearer, isAgentRequest, sameSecret } from "@/lib/agent-auth";
import { runDuePosts } from "@/lib/social";

// Sends scheduled posts that are due (only ones an admin already approved) and finishes Instagram
// reels that were still processing. Call it every 5–15 minutes: Vercel Cron (sends CRON_SECRET)
// or the owner's scheduled Claude task (sends AGENT_API_TOKEN). Safe to call any time.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const ok = sameSecret(bearer(req), process.env.CRON_SECRET) || isAgentRequest(req);
  if (!ok) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const results = await runDuePosts(240_000);
  return Response.json({ ran: results.length, results }, { headers: { "Cache-Control": "no-store" } });
}
