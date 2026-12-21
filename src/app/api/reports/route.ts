import { agentApiEnabled, isAgentRequest } from "@/lib/agent-auth";
import { allow, clientIp } from "@/lib/rate-limit";
import { REPORT_DAYS, buildReport, type ReportDays } from "@/lib/reports";

// Read-only aggregate report for the owner's automated daily/weekly reports.
// GET /api/reports?days=1|7|30 with "Authorization: Bearer <AGENT_API_TOKEN>".
// Off (404) until AGENT_API_TOKEN is set. Returns totals only, never contact details.
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

export async function GET(req: Request) {
  if (!agentApiEnabled()) return json({ error: "Not found" }, 404);
  if (!(await allow(`agent:${await clientIp()}`, 60, 3600))) return json({ error: "Too many requests" }, 429);
  if (!isAgentRequest(req)) return json({ error: "Unauthorized" }, 401);

  const days = Number(new URL(req.url).searchParams.get("days") ?? "7");
  if (!REPORT_DAYS.includes(days as ReportDays)) return json({ error: `days must be one of ${REPORT_DAYS.join(", ")}` }, 400);

  return json(await buildReport(days as ReportDays));
}
